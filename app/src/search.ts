/**
 * Full-text search over the knowledge base, shared by the MCP `kb_search` tool
 * and the sidebar search box in the web viewer. Both entry points must rank
 * pages identically, so the scoring lives here rather than in either caller.
 *
 * Matching is deliberately simple: lowercase substring containment, ANDed across
 * whitespace-separated tokens. No regex is ever built from user input, so a query
 * full of metacharacters is inert rather than dangerous or slow.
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
import { extractSections, plainText, type Section } from "./markdown.js";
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

/** Characters within which a query's terms count as close together: about a sentence. */
const NEARBY = 100;

/**
 * Where in `haystack`, lowercase with its white space collapsed, an excerpt for
 * `tokens` opens: on the query as typed, where the text holds it whole; failing
 * that, on the stretch of at most `NEARBY` characters holding the most of its
 * different terms, the shortest such stretch and the first of equals; and so,
 * where no two of them meet, on the first term to occur. -1 when none does.
 *
 * A page matches with its terms anywhere in it, so opening on the first of them
 * alone could show a stray one far from the rest: "rules out local hidden
 * variables" opened on the "out" of "come out opposite" a section earlier
 * (feedback #145).
 */
function bestTokenIndex(haystack: string, tokens: string[]): number {
  if (!tokens.length) return -1;
  const whole = haystack.indexOf(tokens.join(" "));
  if (whole !== -1) return whole;

  const terms = [...new Set(tokens)];
  const found: { at: number; end: number; term: number }[] = [];
  terms.forEach((term, index) => {
    for (let at = haystack.indexOf(term); at !== -1; at = haystack.indexOf(term, at + 1)) {
      found.push({ at, end: at + term.length, term: index });
    }
  });
  found.sort((a, b) => a.at - b.at);

  // The shortest stretch that ends with each match in turn: it opens on the
  // earliest match within NEARBY of that end, less any match of a term the
  // stretch holds again further on.
  const counts = terms.map(() => 0);
  let held = 0;
  let most = 0;
  let best = -1;
  let shortest = Infinity;
  let first = 0;
  found.forEach((match, last) => {
    if (counts[match.term]++ === 0) held += 1;
    while (first < last && (match.end - found[first].at > NEARBY || counts[found[first].term] > 1)) {
      if (--counts[found[first].term] === 0) held -= 1;
      first += 1;
    }
    const span = match.end - found[first].at;
    // Only a stretch of two terms or more is weighed by its length: one term
    // alone opens on its first.
    if (held > most || (held > 1 && held === most && span < shortest)) {
      most = held;
      best = found[first].at;
      shortest = span;
    }
  });
  return best;
}

/**
 * Where an excerpt for the query opens in `text` (`bestTokenIndex`), as an
 * index into `text` itself.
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
  if (lower.length === text.length) return bestTokenIndex(lower, tokens);

  let mapped = "";
  const origin: number[] = [];
  let at = 0;
  for (const char of text) {
    const lowered = char.toLowerCase();
    mapped += lowered;
    for (let unit = 0; unit < lowered.length; unit += 1) origin.push(at);
    at += char.length;
  }
  const index = bestTokenIndex(mapped, tokens);
  return index === -1 ? -1 : origin[index];
}

/**
 * A keyword-in-context snippet of `body`, a page's text as `plainText` reads
 * it, so that the excerpt shows what the page says rather than its Markdown,
 * and no markup takes up the `lead`. The window starts `lead` characters
 * before the query's place in the body (`bestTokenIndex`: the query whole, or
 * most of its terms together, or else the first of them), moved forward to the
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
 * The heading over the query's place in the body, chosen as the excerpt's is
 * (`bestTokenIndex`), so that a link to the section an agent takes from
 * `kb_search` goes where the excerpt it read is (feedback #145).
 *
 * The body is read as one line, as the excerpt reads its text, noting the
 * source line each character came from: `extractSections` reports each heading
 * by its line. It reads the Markdown where the excerpt reads the page's text,
 * so the two can differ only where markup sits between the words.
 *
 * Returns undefined when that place is above the first heading, which is the
 * honest answer: there is no section to link to.
 */
export function sectionFor(
  query: string,
  body: string,
  sections: Section[]
): { anchor: string; text: string } | undefined {
  if (!sections.length) return undefined;
  const tokens = searchTokens(query);
  if (!tokens.length) return undefined;

  let text = "";
  const lineOf: number[] = [];
  body.split("\n").forEach((source, line) => {
    const words = normalizeText(source);
    if (!words) return;
    if (text) {
      text += " ";
      lineOf.push(line);
    }
    text += words;
    for (let unit = 0; unit < words.length; unit += 1) lineOf.push(line);
  });
  const at = bestTokenIndex(text, tokens);
  if (at === -1) return undefined;

  let found: Section | undefined;
  for (const section of sections) {
    if (section.line <= lineOf[at]) found = section;
    else break;
  }
  // A hit on the heading line itself belongs to that heading, which the
  // `<=` above already picks; a hit before any heading belongs to none.
  return found ? { anchor: found.anchor, text: found.text } : undefined;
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
 *
 * `archived` is the archive, what the live tree leaves out (`archivedIndex`).
 * The archived tree is not: it also holds the live pages an archived one sits
 * under, to place it, and misses a live page under an archived folder.
 */
async function candidates(
  content: Content,
  filter: TreeFilter,
  space?: string
): Promise<PageNode[]> {
  const archive = filter === "archived" ? await content.archivedIndex() : null;
  const top = await content.tree(archive ? "all" : filter);
  const key = space ? content.spaceKeyOf(space) : "";
  const node = key ? top.find((n) => n.slug === key) : undefined;
  const nodes = !space ? flatten(top) : node ? flatten([node]) : [];
  return archive ? nodes.filter((n) => archive.has(n.slug)) : nodes;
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
  const all = await candidates(content, filter, space);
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

  const scored: { hit: Omit<SearchHit, "excerpt">; body: string }[] = [];
  for (const page of pages) {
    if (!page) continue;
    // Folders are pure containers with no body to match — skip them.
    if (isFolderPage(page.data)) continue;

    // Inline notes are annotations *about* a page, not part of it: they must
    // not make a page match, nor window an excerpt onto comment syntax. Stripped once
    // so scoring and the excerpt see exactly the same prose. `kb_list_notes` is
    // how notes are found.
    const searchable = { ...page, body: stripNotes(page.body) };

    const score = scorePage(query, searchable);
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
      body: searchable.body,
    });
  }

  // Reading each hit's text for its excerpt and locating its section each cost
  // a Markdown parse, so they happen after the cut rather than for every page
  // that matched — the sidebar's type-ahead runs this on each keystroke and
  // would otherwise parse the whole KB to throw all but ten of the results away.
  const top = scored
    .sort((a, b) => b.hit.score - a.hit.score || a.hit.title.localeCompare(b.hit.title))
    .slice(0, limit);
  if (!top.length) return [];

  // A `[[link]]` reads as the title the page shows for it.
  const [titles, ids] = await Promise.all([content.titleIndex(), content.idIndex()]);
  return top.map(({ hit, body }) => ({
    ...hit,
    excerpt: excerptFor(
      query,
      plainText(body, (slug) => titles.get(slug), hit.slug, (id) => ids.get(id)),
      hit.summary,
      opts.excerptLead
    ),
    // Sections come from the same note-stripped body the match was found in,
    // so the line numbers line up. The ids still match the rendered page: a
    // heading inside a note comment is consumed by `kb25_note` there too, so
    // the sequence of real headings — and every id derived from it — is the
    // same either way.
    section: sectionFor(query, body, extractSections(body)),
  }));
}
