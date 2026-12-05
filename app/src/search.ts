/**
 * Full-text search over the knowledge base, shared by the MCP `kb_search` tool
 * and the sidebar search box in the web viewer. Both entry points must rank
 * pages identically, so the scoring lives here rather than in either caller.
 *
 * Matching is deliberately simple: lowercase substring containment, ANDed across
 * whitespace-separated tokens. No regex is ever built from user input, so a query
 * full of metacharacters is inert rather than dangerous or slow.
 *
 * A page's body is matched as a reader sees it (`plainTextBlocks`), not as its
 * Markdown: a `[[id:…]]` link counts as the title it shows, and the syntax
 * around the words (`:::` blocks, a link's address, an image's path) not at all,
 * so a query never finds a page by what the page does not say.
 */

import {
  flatten,
  isFolderPage,
  type Content,
  type LoadedPage,
  type PageNode,
  type TreeFilter,
} from "./content.js";
import { labelKey } from "./frontmatter.js";
import { hasAllLabels } from "./labels.js";
import { extractSections, plainTextBlocks, type Section, type TextBlock } from "./markdown.js";
import { stripNotes } from "./notes.js";

export interface SearchHit {
  slug: string;
  /** Stable page id; use it in `[[id:<id>]]` links so they survive moves. */
  id?: string;
  title: string;
  /** Absolute path to the backing .md file, for callers that report locations. */
  fsPath: string;
  archived: boolean;
  tags: string[];
  /** The page's label names, as the tree reports them. */
  labels: string[];
  summary?: string;
  /**
   * The page's text as a reader sees it (`plainText`), no Markdown, windowed
   * around the query where possible.
   */
  excerpt: string;
  /**
   * The section the match falls in, so a caller can link to that heading rather
   * than to the top of the page. Absent when the query matched only the title,
   * slug or tags, or when the match sits above the page's first heading.
   */
  section?: { anchor: string; text: string };
  score: number;
}

export interface SearchOptions {
  /** Which pages to include. Defaults to "live". */
  filter?: TreeFilter;
  /** Maximum hits returned. Defaults to 10. */
  limit?: number;
  /** Restrict to one space (its top-level folder key, e.g. "kb25"). */
  space?: string;
  /** Only pages carrying every one of these labels (compared as `labelKey`). */
  labels?: string[];
  /**
   * Characters of context kept before the match in each excerpt. Defaults to
   * `EXCERPT_LEAD`; a caller that shows only the start of an excerpt passes
   * less, so the match is not cut off.
   */
  excerptLead?: number;
}

/** Characters before the matched term in a body excerpt, and the excerpt's length. */
const EXCERPT_LEAD = 80;
const EXCERPT_LENGTH = 220;

export function normalizeText(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

/** The lowercase terms a query is ANDed over — also what callers highlight. */
export function searchTokens(query: string): string[] {
  return normalizeText(query).split(" ").filter(Boolean);
}

/**
 * Map over items with bounded concurrency, preserving input order. Exported for
 * `kb_list_notes`, which sweeps the same page set this module does and wants the
 * same "don't open the whole KB at once" behaviour.
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}

export function scorePage(query: string, page: LoadedPage | null): number {
  if (!page) return 0;

  const normalizedQuery = normalizeText(query);
  const tokens = searchTokens(query);
  const title = normalizeText(page.data.title);
  const slug = normalizeText(page.slug);
  const summary = normalizeText(page.data.summary ?? "");
  const tags = normalizeText((page.data.tags ?? []).join(" "));
  const body = normalizeText(page.body);
  const haystack = `${title} ${slug} ${summary} ${tags} ${body}`;

  if (!tokens.every((token) => haystack.includes(token))) return 0;

  let score = 1;
  for (const token of tokens) {
    if (title.includes(token)) score += 8;
    if (slug.includes(token)) score += 5;
    if (tags.includes(token)) score += 4;
    if (summary.includes(token)) score += 3;
    if (body.includes(token)) score += 1;
  }
  if (title.includes(normalizedQuery)) score += 12;
  if (slug.includes(normalizedQuery)) score += 6;
  if (summary.includes(normalizedQuery)) score += 5;
  if (body.includes(normalizedQuery)) score += 2;
  return score;
}

/** Earliest position at which any query token appears, or -1 for none. */
function firstTokenIndex(haystack: string, tokens: string[]): number {
  let best = -1;
  for (const token of tokens) {
    const at = haystack.indexOf(token);
    if (at !== -1 && (best === -1 || at < best)) best = at;
  }
  return best;
}

/**
 * Where the first query term occurs in `text`, as an index into `text` itself.
 *
 * The terms are lowercase, so they are looked for in a lowercased copy. Most
 * text keeps its length when lowercased, and then an index in the copy is the
 * same index in `text`. A few characters do not: the capital dotted İ (U+0130)
 * lowercases to two code units, so each one before the match would push the
 * index a character too far (feedback #83, on Turkish and Azerbaijani pages).
 * For such text the copy is built a character at a time, noting where in
 * `text` each of its code units came from.
 */
function matchIndex(text: string, tokens: string[]): number {
  const lower = text.toLowerCase();
  if (lower.length === text.length) return firstTokenIndex(lower, tokens);

  let mapped = "";
  const origin: number[] = [];
  let at = 0;
  for (const char of text) {
    const lowered = char.toLowerCase();
    mapped += lowered;
    for (let unit = 0; unit < lowered.length; unit += 1) origin.push(at);
    at += char.length;
  }
  const index = firstTokenIndex(mapped, tokens);
  return index === -1 ? -1 : origin[index];
}

/**
 * A keyword-in-context snippet of `body`, a page's text as `plainText` reads
 * it, so that the excerpt shows what the page says rather than its Markdown,
 * and no markup takes up the `lead`. The window starts `lead` characters
 * before the first query term that occurs in the body, moved forward to the
 * start of a word so it never opens on the tail of one ("...dov,"), and runs
 * for `EXCERPT_LENGTH` characters. Falls back to the page's `summary` (then
 * the body's opening) only when the query matched somewhere else entirely — a
 * title, slug or tag hit, or markup the text leaves out, such as a link's id —
 * so a page having a summary never costs the user their highlight.
 */
export function excerptFor(query: string, body: string, summary?: string, lead = EXCERPT_LEAD): string {
  const tokens = searchTokens(query);
  const text = body.replace(/\s+/g, " ").trim();
  const index = text ? matchIndex(text, tokens) : -1;

  if (index === -1) return summary ?? clamp(text, 0);

  return clamp(text, wordStart(text, Math.max(0, index - Math.max(0, lead)), index));
}

/**
 * Move a window's start forward to the next word, without passing `limit`
 * (the match). A start already at a word's beginning stays, and so does one
 * with no space between it and the match.
 */
function wordStart(text: string, start: number, limit: number): number {
  if (start === 0 || text[start - 1] === " ") return start;
  const space = text.indexOf(" ", start);
  return space !== -1 && space < limit ? space + 1 : start;
}

/**
 * The heading a query's first body match sits under.
 *
 * Works in lines rather than characters on purpose: `excerptFor` above windows
 * a whitespace-collapsed copy of the text, so the index it finds cannot be
 * mapped back to a position in the source — but `extractSections` reports each
 * heading's line, and each of the page's text `blocks` the line it starts on,
 * so the first block holding a query term lines the two up directly. The
 * blocks are the text the page was matched on, so a term found only in the
 * Markdown around them, such as a link's address, places no match.
 *
 * Returns undefined when the term appears only above the first heading, which is
 * the honest answer: there is no section to link to.
 */
export function sectionFor(
  query: string,
  blocks: readonly TextBlock[],
  sections: Section[]
): { anchor: string; text: string } | undefined {
  if (!sections.length) return undefined;
  const tokens = searchTokens(query);
  if (!tokens.length) return undefined;

  const hit = blocks.find((block) => {
    const haystack = normalizeText(block.text);
    return tokens.some((token) => haystack.includes(token));
  });
  if (!hit) return undefined;

  let found: Section | undefined;
  for (const section of sections) {
    if (section.line <= hit.line) found = section;
    else break;
  }
  // A hit on the heading line itself belongs to that heading, which the
  // `<=` above already picks; a hit before any heading belongs to none.
  return found ? { anchor: found.anchor, text: found.text } : undefined;
}

/** What a `[[link]]` reads as: the KB's slug → title and id → slug maps. */
interface LinkIndexes {
  titles: Map<string, string>;
  ids: Map<string, string>;
}

/**
 * Both maps from one walk of the whole tree, as `Content.titleIndex` and
 * `Content.idIndex` build them (an id two pages carry goes to the first).
 */
async function linkIndexes(content: Content): Promise<LinkIndexes> {
  const titles = new Map<string, string>();
  const ids = new Map<string, string>();
  for (const node of flatten(await content.tree("all"))) {
    titles.set(node.slug, node.title);
    if (node.id && !ids.has(node.id)) ids.set(node.id, node.slug);
  }
  return { titles, ids };
}

/** A page's text as search reads it, and what reading it depended on. */
interface ReadText {
  /** The note-stripped body it was read from. */
  source: string;
  blocks: TextBlock[];
  /** The blocks joined: what the body is scored and excerpted on. */
  text: string;
  /** Every link title and id it looked up, with the answer it got. */
  lookups: { kind: "title" | "id"; key: string; value: string | undefined }[];
}

/**
 * Each page's text, kept between searches. Reading a page's text costs a
 * Markdown parse, a few milliseconds a page, and the sidebar searches the
 * whole KB on each keystroke, so a page is read again only when its body
 * changes or a link on it would now read differently (its target renamed,
 * moved or gone). Keyed by the `Content`, so each KB keeps its own.
 */
const readTexts = new WeakMap<Content, Map<string, ReadText>>();

function readText(content: Content, slug: string, source: string, links: LinkIndexes): ReadText {
  let pages = readTexts.get(content);
  if (!pages) readTexts.set(content, (pages = new Map()));
  const kept = pages.get(slug);
  const current = (lookup: ReadText["lookups"][number]) =>
    (lookup.kind === "title" ? links.titles : links.ids).get(lookup.key) === lookup.value;
  if (kept && kept.source === source && kept.lookups.every(current)) return kept;

  const lookups: ReadText["lookups"] = [];
  const lookUp = (kind: "title" | "id", map: Map<string, string>) => (key: string) => {
    const value = map.get(key);
    lookups.push({ kind, key, value });
    return value;
  };
  const blocks = plainTextBlocks(source, lookUp("title", links.titles), slug, lookUp("id", links.ids));
  const read = { source, blocks, text: blocks.map((block) => block.text).join(" "), lookups };
  pages.set(slug, read);
  return read;
}

function clamp(text: string, start: number): string {
  if (!text) return "";
  const end = Math.min(text.length, start + EXCERPT_LENGTH);
  const prefix = start > 0 ? "..." : "";
  const suffix = end < text.length ? "..." : "";
  return `${prefix}${text.slice(start, end)}${suffix}`;
}

/**
 * Every page a search should consider. Scoping to a space includes the space's
 * own landing page, which `Content.spaceTree` deliberately omits — in the sidebar
 * that page is the one sitting at the top of the switcher, so leaving it
 * unsearchable is surprising.
 */
async function candidates(
  content: Content,
  filter: TreeFilter,
  space?: string
): Promise<PageNode[]> {
  const top = await content.tree(filter);
  if (!space) return flatten(top);

  const key = content.spaceKeyOf(space);
  const node = key ? top.find((n) => n.slug === key) : undefined;
  return node ? flatten([node]) : [];
}

export async function searchPages(
  content: Content,
  query: string,
  opts: SearchOptions = {}
): Promise<SearchHit[]> {
  const { filter = "live", limit = 10, space } = opts;
  if (!searchTokens(query).length) return [];

  // The label filter reads the tree nodes, so it narrows the set before a
  // single page is loaded rather than after scoring them all.
  const labelKeys = (opts.labels ?? []).map(labelKey).filter(Boolean);
  const [all, links] = await Promise.all([candidates(content, filter, space), linkIndexes(content)]);
  const nodes = labelKeys.length ? all.filter((node) => hasAllLabels(node, labelKeys)) : all;
  const labelsBySlug = new Map(nodes.map((node) => [node.slug, node.labels ?? []]));

  // Load pages concurrently instead of serially. The tree walk above has
  // already warmed Content's parse cache, so these resolve to cheap cache hits;
  // bounded concurrency keeps the cold path from opening too many files at once.
  const pages = await mapWithConcurrency(nodes, 32, async (node) => {
    try {
      return await content.load(node.slug);
    } catch {
      return null; // skip pages with unreadable or invalid frontmatter
    }
  });

  const scored: { hit: Omit<SearchHit, "excerpt">; body: string; read: ReadText }[] = [];
  for (const page of pages) {
    if (!page) continue;
    // Folders are pure containers with no body to match — skip them.
    if (isFolderPage(page.data)) continue;

    // Inline notes are annotations *about* a page, not part of it: they must
    // not make a page match, nor window an excerpt onto comment syntax. Stripped
    // before the page's text is read, so scoring and the excerpt see exactly the
    // same prose. `kb_list_notes` is how notes are found.
    const body = stripNotes(page.body);
    const read = readText(content, page.slug, body, links);

    const score = scorePage(query, { ...page, body: read.text });
    if (score === 0) continue;

    scored.push({
      hit: {
        slug: page.slug,
        id: page.data.id,
        title: page.data.title,
        fsPath: page.fsPath,
        archived: page.data.archived === true,
        tags: page.data.tags ?? [],
        labels: labelsBySlug.get(page.slug) ?? [],
        summary: page.data.summary,
        score,
      },
      body,
      read,
    });
  }

  // Locating each hit's section costs a Markdown parse, so it happens after
  // the cut rather than for every page that matched — the sidebar's type-ahead
  // runs this on each keystroke and would otherwise parse the whole KB to
  // throw all but ten of the results away.
  const top = scored
    .sort((a, b) => b.hit.score - a.hit.score || a.hit.title.localeCompare(b.hit.title))
    .slice(0, limit);
  return top.map(({ hit, body, read }) => ({
    ...hit,
    excerpt: excerptFor(query, read.text, hit.summary, opts.excerptLead),
    // Sections come from the same note-stripped body the text was read from,
    // so the line numbers line up. The ids still match the rendered page: a
    // heading inside a note comment is consumed by `kb25_note` there too, so
    // the sequence of real headings — and every id derived from it — is the
    // same either way.
    section: sectionFor(query, read.blocks, extractSections(body)),
  }));
}
