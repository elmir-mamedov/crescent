import MarkdownIt from "markdown-it";
import type Token from "markdown-it/lib/token.mjs";
import type StateInline from "markdown-it/lib/rules_inline/state_inline.mjs";
import type StateBlock from "markdown-it/lib/rules_block/state_block.mjs";
import type StateCore from "markdown-it/lib/rules_core/state_core.mjs";
import hljs from "highlight.js";
import katex from "katex";
// Registers `\ce{…}` and `\pu{…}` for chemical equations and units.
import "katex/contrib/mhchem";
import { createHash } from "node:crypto";
import { isWidgetName } from "./assets.js";
import { normalizeQuote, parseNotes, type Note } from "./notes.js";

/**
 * Resolve a [[wiki-link]] target against the page it appears on.
 *
 * A bare target like `crif-credit-report` written on
 * `pdf-extraction/crif-credit-report/backlog` should land on the page of that
 * name within the same space, not at the repo root (`/crif-credit-report`). We
 * try candidates from most specific (a child of the current page) up through
 * each ancestor to the space root, then the bare target, and return the first
 * that names a real page. A leading slash forces an absolute, repo-root target.
 */
export function resolveWikiTarget(
  rawTarget: string,
  currentSlug: string,
  isPage: (slug: string) => boolean
): string {
  const target = rawTarget.trim().replace(/^\/+/, "");
  if (!target) return target;
  // Explicit absolute target ("/foo/bar") is used verbatim.
  if (rawTarget.trim().startsWith("/")) return target;

  const segments = currentSlug ? currentSlug.split("/") : [];
  const candidates: string[] = [];
  if (currentSlug) candidates.push(`${currentSlug}/${target}`); // a child page
  for (let i = segments.length - 1; i >= 1; i -= 1) {
    candidates.push(`${segments.slice(0, i).join("/")}/${target}`); // ancestors
  }
  candidates.push(target); // bare, repo-root

  for (const candidate of candidates) {
    if (isPage(candidate)) return candidate;
  }

  // No match: keep a broken link inside the current space rather than sending
  // it to the repo root.
  const spaceKey = segments[0];
  return spaceKey ? `${spaceKey}/${target}` : target;
}

/**
 * A heading's URL fragment, so a reader or an agent can link to one section of a
 * page rather than to the whole thing.
 *
 * Decomposing and dropping combining marks folds `Kosťukovič` to `kostukovic`,
 * which is what keeps a Czech heading's anchor short and typable once a browser
 * percent-encodes it. What does not decompose is kept rather than deleted: this
 * KB has Chinese headings (`一句话`), and the ASCII-only rule `content.ts` uses
 * for filenames would leave those with no anchor at all.
 *
 * A literal hyphen is a separator like any other character, not something to
 * preserve: keeping it would turn `P1 - Multi` into `p1---multi`, because the
 * spaces on either side each match on their own. Underscores do survive, so
 * `claude_code_launcher` stays one readable identifier.
 *
 * Quotes are deleted rather than separated so `isn't` reads `isnt`, and both the
 * straight and curly shapes are listed because a heading is slugged from its raw
 * source, where `typographer` has not curled them yet, while a `{#pin}` is
 * stripped from the rendered text, where it has.
 */
export function headingSlug(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/['‘’"“”]/g, "")
    .replace(/[^\p{L}\p{N}_]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * An explicit anchor pinned to the end of a heading: `## Rate limits {#limits}`.
 * A slug derived from the text silently breaks every inbound link when the
 * heading is reworded; a pin is how a link worth keeping is protected.
 */
const SECTION_PIN = /\s*\{#([\p{L}\p{N}_-]+)\}\s*$/u;

/**
 * The same shape, but incurious about what sits between the braces. Used only to
 * strip a pin the strict pattern has already recognised in the raw source: by
 * the time the rendered text is reached, `typographer` has turned a pin's `--`
 * into an en-dash, which the strict pattern no longer matches — and the pin
 * would be left showing in the heading.
 */
const SECTION_PIN_RENDERED = /\s*\{#[^}\n]*\}\s*$/;

/** What a heading with no sluggable characters at all falls back to. */
const SECTION_FALLBACK = "section";

/**
 * Ids a heading must not take, because the page already uses them for something
 * else. `getElementById` returns the first match in document order, and every
 * heading precedes `layout()`'s own `<div id="kb25-notes">` — so a heading
 * titled "KB25 notes" would answer to that lookup and the notes feature would go
 * dark with nothing logged anywhere.
 */
const RESERVED_SECTION_IDS = ["kb25-notes"];

/**
 * Claim `base` for this page, suffixing `-2`, `-3`, … until it is free.
 *
 * `taken` holds ids that were actually emitted, not the base names they came
 * from: a page with three `## Problem` headings *and* a literal `## problem-2`
 * heading hands out `problem-2` twice if you only count bases.
 *
 * `avoid` additionally holds every id pinned anywhere on the page, so a derived
 * slug steps over a name some later heading has reserved for itself.
 */
function reserveSectionId(taken: Set<string>, base: string, avoid?: Set<string>): string {
  let id = base;
  for (let n = 2; taken.has(id) || avoid?.has(id); n += 1) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

/**
 * Split a `#section` suffix off a link target.
 *
 * Exported because the move/rename rewriter in `content.ts` has to make the same
 * cut: it remaps the page part of a wiki-link and must put the fragment back
 * untouched, or a link to a section stops being rewritten when the page moves.
 */
export function splitFragment(raw: string): { target: string; fragment: string } {
  const hash = raw.indexOf("#");
  if (hash === -1) return { target: raw, fragment: "" };
  return { target: raw.slice(0, hash), fragment: raw.slice(hash + 1).trim() };
}

/** A fragment as an href suffix, encoded so a non-ASCII anchor resolves. */
function fragmentHref(fragment: string): string {
  return fragment ? "#" + encodeURIComponent(fragment) : "";
}

/** A page slug as a root-relative href, each segment encoded, plus a fragment. */
function pageHref(slug: string, fragment = ""): string {
  const path = slug.split("/").map(encodeURIComponent).join("/");
  return "/" + path + fragmentHref(fragment);
}

/**
 * The page a link inside crescent leads to, read off its href: `/space/page#part`
 * gives `space/page`. Null for a link elsewhere, a file in `_assets/` or one of
 * crescent's own routes (`/_search`).
 */
function hrefPageSlug(href: string): string | null {
  if (!href.startsWith("/") || href.startsWith("//")) return null;
  const path = href.replace(/[?#].*$/, "").replace(/^\/+|\/+$/g, "");
  if (!path || path.startsWith("_") || path.includes("/_")) return null;
  try {
    return path.split("/").map(decodeURIComponent).join("/");
  } catch {
    return null;
  }
}

/**
 * Mark the links that lead into the archive, so that a reader knows where one
 * goes before following it: the link gets `archived-link`, and its close a
 * flag the renderer draws `(archived)` after. Wiki-links and Markdown links
 * alike, since both have their href by now. The pages found are parked on
 * `env` as `kb25ArchivedLinks`, which is how the MCP server tells an agent the
 * same thing.
 */
function markArchivedLinks(isArchived: (slug: string) => boolean) {
  return (state: StateCore) => {
    const found: string[] = [];
    for (const block of state.tokens) {
      if (block.type !== "inline" || !block.children) continue;
      // Links do not nest, so the next close after an open is its own.
      let marking = false;
      for (const token of block.children) {
        if (token.type === "link_open") {
          const slug = hrefPageSlug(token.attrGet("href") ?? "");
          marking = slug !== null && isArchived(slug);
          if (!marking) continue;
          token.attrJoin("class", "archived-link");
          if (!found.includes(slug!)) found.push(slug!);
        } else if (token.type === "link_close" && marking) {
          token.meta = { ...(token.meta ?? {}), archivedLink: true };
          marking = false;
        }
      }
    }
    if (found.length && state.env) (state.env as Record<string, unknown>).kb25ArchivedLinks = found;
  };
}

/** A trailing `=WxH` size spec inside an image's parens: `=600x`, `=600x400`, `=x400`. */
const IMAGE_SIZE_RE = /^=(\d*)x(\d*)/;

/** An opening or closing code fence: three or more backticks or tildes. */
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

/** A GFM table's delimiter row — the `| --- | :--: |` line under its header. */
const TABLE_DELIMITER_RE = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

/** One whole `[[…]]` wiki-link, the same span the inline rule below claims. */
const WIKILINK_RE = /\[\[[^\]\n]*\]\]/g;

/** The delimiter row under a table header. A `|`-less `---` is a setext rule. */
function isTableDelimiter(line: string): boolean {
  return line.includes("|") && TABLE_DELIMITER_RE.test(line);
}

/** Escape every not-already-escaped `|` inside the wiki-links on one line. */
function escapeWikiPipes(line: string): string {
  if (!line.includes("[[")) return line;
  return line.replace(WIKILINK_RE, (span) => span.replace(/(?<!\\)\|/g, "\\|"));
}

/**
 * Escape the `|` in `[[target|Label]]` wiki-links that sit inside a table row.
 *
 * A table row is split into cells before any inline rule runs, so a wiki-link's
 * alias pipe reads as a cell boundary: `[[id:abc|ledger]]` ends the cell after
 * `[[id:abc`, and the rest spills into a column the header does not have, where
 * it is dropped. Escaping is the GFM-sanctioned fix, and the cell splitter takes
 * the backslash back off again — so the inline rule still sees the plain
 * `[[id:abc|ledger]]` it expects, and only the two characters between the source
 * and the cell change. Doing it here rather than asking every author (and every
 * LLM writing a page) to remember `\|` keeps one wiki-link syntax across a page.
 *
 * Rows are found by the shape markdown-it itself looks for — a line containing
 * `|` followed by a `| --- |` delimiter row, running to the next blank line —
 * with fenced code skipped. The scan deliberately errs towards marking too much:
 * markdown-it ends a table at several kinds of line this does not model, and an
 * escape that lands outside a real table costs nothing, because the inline rule
 * unescapes `\|` before splitting target from label. It errs the other way for a
 * table nested inside a blockquote or a list item, which it does not recognise
 * at all; the pipe still has to be written `\|` by hand there.
 */
function escapeTableWikiPipes(src: string): string {
  if (!src.includes("[[")) return src;

  const lines = src.split("\n");
  let fence = "";
  let inTable = false;
  let changed = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    // Fence tracking mirrors `scanNotes`: a table cannot open inside a fence,
    // and a `[[a|b]]` written in a code sample is text, not a link.
    const rail = FENCE_RE.exec(line);
    if (fence) {
      if (rail && rail[1][0] === fence[0] && rail[1].length >= fence.length && !rail[2].trim()) {
        fence = "";
      }
      continue;
    }
    if (rail && !(rail[1][0] === "`" && rail[2].includes("`"))) {
      fence = rail[1];
      inTable = false;
      continue;
    }

    if (inTable) {
      if (!line.trim()) {
        inTable = false;
        continue;
      }
    } else if (line.includes("|") && line.trim() && isTableDelimiter(lines[i + 1] ?? "")) {
      inTable = true; // this is the header; the delimiter row follows
    } else {
      continue;
    }

    const escaped = escapeWikiPipes(line);
    if (escaped !== line) {
      lines[i] = escaped;
      changed = true;
    }
  }

  return changed ? lines.join("\n") : src;
}

/** markdown-it's own whitespace test, inlined to avoid a deep internal import. */
function isSpaceCode(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0c || code === 0x0d;
}

/**
 * markdown-it's `image` inline rule, extended to accept an optional `=WxH`
 * size spec before the closing paren:
 *
 *     ![alt](_assets/diagram.png =600x)      → width 600, height unset
 *     ![alt](_assets/diagram.png =600x400)   → both set
 *     ![alt](_assets/diagram.png "Title" =600x)
 *
 * The size must be separated from the destination by whitespace, otherwise
 * markdown-it reads it as part of the URL. Tokens are ordinary `image` tokens,
 * so the `_assets` src rewrite and the default renderer still apply unchanged.
 */
function imageWithSize(state: StateInline, silent: boolean): boolean {
  let code: number;
  let label: string | undefined;
  let pos: number;
  let res: { ok: boolean; pos: number; str: string };
  let title: string;
  let start: number;
  let href = "";
  let width = "";
  let height = "";
  const oldPos = state.pos;
  const max = state.posMax;

  if (state.src.charCodeAt(state.pos) !== 0x21 /* ! */) return false;
  if (state.src.charCodeAt(state.pos + 1) !== 0x5b /* [ */) return false;

  const labelStart = state.pos + 2;
  const labelEnd = state.md.helpers.parseLinkLabel(state, state.pos + 1, false);
  if (labelEnd < 0) return false; // no closing ']', not an image

  pos = labelEnd + 1;
  if (pos < max && state.src.charCodeAt(pos) === 0x28 /* ( */) {
    // Inline form: ![alt](  <href>  "title"  =WxH  )
    pos++;
    for (; pos < max; pos++) {
      if (!isSpaceCode(state.src.charCodeAt(pos))) break;
    }
    if (pos >= max) return false;

    start = pos;
    res = state.md.helpers.parseLinkDestination(state.src, pos, state.posMax);
    if (res.ok) {
      href = state.md.normalizeLink(res.str);
      if (state.md.validateLink(href)) pos = res.pos;
      else href = "";
    }

    start = pos;
    for (; pos < max; pos++) {
      if (!isSpaceCode(state.src.charCodeAt(pos))) break;
    }

    res = state.md.helpers.parseLinkTitle(state.src, pos, state.posMax);
    if (pos < max && start !== pos && res.ok) {
      title = res.str;
      pos = res.pos;
      for (; pos < max; pos++) {
        if (!isSpaceCode(state.src.charCodeAt(pos))) break;
      }
    } else {
      title = "";
    }

    // The one addition to markdown-it's rule: an optional `=WxH` spec. A spec
    // with neither dimension (`=x`) is not treated as a size, so the closing
    // paren check below rejects the image rather than emitting empty attrs.
    const sizeMatch = IMAGE_SIZE_RE.exec(state.src.slice(pos, state.posMax));
    if (sizeMatch && (sizeMatch[1] || sizeMatch[2])) {
      width = sizeMatch[1];
      height = sizeMatch[2];
      pos += sizeMatch[0].length;
      for (; pos < max; pos++) {
        if (!isSpaceCode(state.src.charCodeAt(pos))) break;
      }
    }

    if (pos >= max || state.src.charCodeAt(pos) !== 0x29 /* ) */) {
      state.pos = oldPos;
      return false;
    }
    pos++;
  } else {
    // Reference form: ![alt][ref] — unchanged from markdown-it, no size spec.
    if (typeof state.env.references === "undefined") return false;

    if (pos < max && state.src.charCodeAt(pos) === 0x5b /* [ */) {
      start = pos + 1;
      pos = state.md.helpers.parseLinkLabel(state, pos);
      if (pos >= 0) label = state.src.slice(start, pos++);
      else pos = labelEnd + 1;
    } else {
      pos = labelEnd + 1;
    }

    if (!label) label = state.src.slice(labelStart, labelEnd);

    const ref = state.env.references[label.toUpperCase().replace(/\s+/g, " ")];
    if (!ref) {
      state.pos = oldPos;
      return false;
    }
    href = ref.href;
    title = ref.title;
  }

  if (!silent) {
    const content = state.src.slice(labelStart, labelEnd);
    const tokens: Token[] = [];
    state.md.inline.parse(content, state.md, state.env, tokens);

    const token = state.push("image", "img", 0);
    const attrs: [string, string][] = [
      ["src", href],
      ["alt", ""],
    ];
    token.attrs = attrs;
    token.children = tokens;
    token.content = content;

    if (title) attrs.push(["title", title]);
    if (width) attrs.push(["width", width]);
    if (height) attrs.push(["height", height]);
  }

  state.pos = pos;
  state.posMax = max;
  return true;
}

/**
 * TeX math, `$…$` inline and `$$…$$` on display, typeset by KaTeX on the
 * server. A page with a formula needs KaTeX's stylesheet and fonts, which
 * `layout` links when the HTML has one, but no script.
 *
 * The formula has to be claimed while parsing. Left in the text, TeX's own
 * backslashes read as Markdown escapes — `\,` comes out a bare comma, `\{` a
 * brace — and its `*` and `_` as emphasis, so it is already damaged before
 * anything could look for it in the finished HTML.
 *
 * Single dollars follow Pandoc, so prose that mentions money stays prose: the
 * opening `$` needs a non-space after it, and the next unescaped `$` closes only
 * with a non-space before it and no digit after. `$5 and $10` has no closer and
 * is left as text. `\$` is a literal dollar, inside a formula or out.
 *
 * Agents also space a formula inside its dollars, as in `$ \boxed{x} $`, the
 * way they space `\( x \)` (feedback issue #19), and Pandoc leaves that as
 * text. Such a pair is taken when what it holds reads as TeX (see
 * `spacedReadsAsTex`), so `3 $ bananas and 5 $ apples` still stays prose.
 */
function mathInline(state: StateInline, silent: boolean): boolean {
  const src = state.src;
  const start = state.pos;
  if (src.charCodeAt(start) !== 0x24 /* $ */) return false;

  // `$$…$$` in the middle of a paragraph is display math all the same.
  const display = src.charCodeAt(start + 1) === 0x24;
  const open = display ? 2 : 1;
  let end: number;
  let tex: string;
  let spaced = false;
  if (display) {
    end = src.indexOf("$$", start + 2);
    if (end < 0 || end >= state.posMax) return false;
    tex = src.slice(start + 2, end).trim();
    if (!tex) return false;
  } else {
    const formula = singleDollar(src, start, state.posMax);
    if (!formula) return false;
    ({ end, tex, spaced } = formula);
  }

  if (!silent) {
    const token = state.push("math_inline", "math", 0);
    token.content = tex;
    token.markup = display ? "$$" : "$";
    if (spaced) token.meta = { spaced };
  }
  state.pos = end + open;
  return true;
}

/**
 * The single-dollar formula whose `$` is at `start`, by the rule `mathInline`
 * describes: the index of its closing `$`, the TeX between, and whether it is
 * spaced inside its dollars. Undefined when that `$` opens no formula.
 */
export function singleDollar(
  src: string,
  start: number,
  max: number
): { end: number; tex: string; spaced: boolean } | undefined {
  let end = -1;
  for (let pos = start + 1; pos < max; pos += 1) {
    const code = src.charCodeAt(pos);
    if (code === 0x5c /* \ */) {
      pos += 1;
      continue;
    }
    if (code !== 0x24) continue;
    if (!/[0-9]/.test(src.charAt(pos + 1))) end = pos;
    break;
  }
  if (end < 0) return undefined;
  const tex = src.slice(start + 1, end).trim();
  const spaced = isSpaceCode(src.charCodeAt(start + 1)) || isSpaceCode(src.charCodeAt(end - 1));
  if (!tex || (spaced && !spacedReadsAsTex(tex))) return undefined;
  return { end, tex, spaced };
}

/**
 * LaTeX's own delimiters, `\(…\)` inline and `\[…\]` on display. They are what
 * most AI tools write, so a page an agent drafted arrives with them (feedback
 * issue #8). In Markdown both openers are escapes, so unclaimed they come out as
 * a bare `(` and `[` and the formula between them is damaged like any other TeX.
 *
 * The closer has to be in the same paragraph, or the opener stays an escape. A
 * `\[…\]` must also read as TeX (see `readsAsTex`): escaping a bracket is how
 * Markdown keeps `\[1\]` or `\[sic\]` from starting a link, and converters such
 * as Pandoc write every bracket that way. A parenthesis rarely needs escaping,
 * so `\(n\)` is taken as it stands.
 *
 * The same delimiters doubled, `\\(…\\)` and `\\[…\\]`, are the convention of
 * sites that run MathJax in the browser, where Markdown eats one backslash
 * before MathJax sees the formula, and agents write them too (feedback issue
 * #76). The formula is what such a site would typeset: what is between the
 * delimiters read as Markdown text, so `\\circ` is `\circ` and `\,` a comma.
 * Escaping a backslash is also how Markdown shows a literal `\(`, so the
 * doubled form is taken only when what it holds reads as TeX.
 *
 * This is the last form the renderer learns. A page an agent writes through
 * the MCP server is put into `$…$` and `$$…$$` before it is saved
 * (math-normalize.ts), and a new way of writing math is handled there, as a
 * conversion or a refusal the agent can act on, rather than by another rule
 * here.
 */
function mathBracketInline(state: StateInline, silent: boolean): boolean {
  const src = state.src;
  const start = state.pos;
  if (src.charCodeAt(start) !== 0x5c /* \ */) return false;
  const doubled = src.charCodeAt(start + 1) === 0x5c;
  const open = doubled ? 3 : 2;
  const opener = src.charCodeAt(start + open - 1);
  const display = opener === 0x5b; /* [ */
  if (!display && opener !== 0x28 /* ( */) return false;
  const closer = display ? 0x5d /* ] */ : 0x29; /* ) */

  const end = bracketCloser(src, start + open, state.posMax, closer, doubled);
  if (end < 0) return false;
  const inner = src.slice(start + open, end);
  const tex = (doubled ? unescapeMarkdown(inner) : inner).trim();
  if (!tex || ((display || doubled) && !readsAsTex(tex))) return false;

  if (!silent) {
    const token = state.push("math_inline", "math", 0);
    token.content = tex;
    token.markup = src.slice(start, start + open);
  }
  state.pos = end + open;
  return true;
}

/**
 * Where the `\)` or `\]` (`\\)` or `\\]` when `doubled`) closing a formula
 * opened before `from` starts, or -1. A backslash and the character after it
 * are taken together, so `\\`, `\{` and the like are TeX's own, never the
 * closer.
 */
export function bracketCloser(src: string, from: number, max: number, closer: number, doubled: boolean): number {
  const width = doubled ? 3 : 2;
  for (let pos = from; pos + width <= max; pos += 1) {
    if (src.charCodeAt(pos) !== 0x5c) continue;
    if (doubled ? src.charCodeAt(pos + 1) === 0x5c && src.charCodeAt(pos + 2) === closer : src.charCodeAt(pos + 1) === closer) {
      return pos;
    }
    pos += 1;
  }
  return -1;
}

/**
 * Text as Markdown reads it, before any other rule: a backslash before ASCII
 * punctuation escapes it, and every other backslash stays.
 */
export function unescapeMarkdown(text: string): string {
  return text.replace(/\\([!-/:-@[-`{-~])/g, "$1");
}

/**
 * Whether the text between `\[` and `\]` is a formula rather than escaped
 * brackets around prose: a command such as `\frac`, or a sub- or superscript,
 * brace, or relation that prose between brackets would not have. A display
 * formula with none of them — a lone `\[x\]` — stays text.
 */
export function readsAsTex(tex: string): boolean {
  return /\\[A-Za-z]|[\^_{}=<>+]/.test(tex);
}

/**
 * Whether a `$…$` spaced inside its dollars is a formula rather than prose
 * between two prices. It needs something only TeX writes: a command such as
 * `\boxed`, or a sub- or superscript such as `k_L`, `x^2` or `k_{L,b}`. The
 * relations `readsAsTex` also counts are not enough, since `3 $ + 5 $ = 8 $` is
 * arithmetic on prices, and neither is a lone `_` inside a word like `MAX_PRICE`.
 *
 * It must also not run as prose, which `3 $ per m^2 and 5 $` does: with
 * commands and brace groups set aside, where `\text{…}` keeps its words, a
 * formula has at most one lowercase word of three letters or more, such as a
 * bare `exp` or `mol`.
 */
function spacedReadsAsTex(tex: string): boolean {
  if (!/\\[A-Za-z]|[\w)}\]]\^|[\w)}\]]_(?:\{|[A-Za-z0-9](?![A-Za-z0-9]))/.test(tex)) return false;
  let rest = tex.replace(/\\(?:[A-Za-z]+|[^A-Za-z])/g, " ");
  while (/\{[^{}]*\}/.test(rest)) rest = rest.replace(/\{[^{}]*\}/g, " ");
  const words = rest.split(/[^\p{L}]+/u).filter((word) => /^\p{Ll}{3,}$/u.test(word));
  return words.length < 2;
}

/** Whether a math token's delimiters ask for display rather than inline. */
export function isDisplayMath(markup: string): boolean {
  return markup === "$$" || markup === "\\[" || markup === "\\\\[";
}

/**
 * A `$$`, `\[` or `\\[` display formula standing as its own block. The inline
 * rules would take it too, but only while its lines read as a paragraph — a
 * line inside it that starts `- ` or `1. ` would break it into a list first. A
 * blank line ends the search for the closer (TeX refuses one in math anyway),
 * so a formula left unclosed costs a paragraph of raw text rather than the rest
 * of the page.
 */
function mathBlock(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const first = blockLine(state, startLine);
  const delimiters = first.startsWith("$$")
    ? ["$$", "$$"]
    : first.startsWith("\\[")
      ? ["\\[", "\\]"]
      : first.startsWith("\\\\[")
        ? ["\\\\[", "\\\\]"]
        : undefined;
  if (!delimiters) return false;
  const [opener, closer] = delimiters;
  const width = opener.length;

  let tex: string;
  let last = startLine;
  const close = first.indexOf(closer, width);
  if (close >= 0) {
    // One line, `$$ … $$`. Anything after the closer makes it a paragraph that
    // opens with a formula, which the inline rules handle.
    if (first.slice(close + width).trim()) return false;
    tex = first.slice(width, close);
  } else {
    for (last = startLine + 1; last < endLine; last += 1) {
      const line = blockLine(state, last);
      if (!line.trim() || state.sCount[last] < state.blkIndent) return false;
      if (line.trimEnd().endsWith(closer)) break;
    }
    if (last >= endLine) return false;
    const between =
      last > startLine + 1 ? [state.getLines(startLine + 1, last, state.blkIndent, false)] : [];
    tex = [first.slice(width), ...between, blockLine(state, last).trimEnd().slice(0, -width)].join("\n");
  }
  // The doubled form's formula is its text as Markdown reads it (see
  // mathBracketInline).
  if (opener === "\\\\[") tex = unescapeMarkdown(tex);
  if (!tex.trim() || (opener !== "$$" && !readsAsTex(tex))) return false;
  if (silent) return true;

  const token = state.push("math_block", "math", 0);
  token.block = true;
  token.content = tex.trim();
  token.markup = opener;
  token.map = [startLine, last + 1];
  state.line = last + 1;
  return true;
}

/**
 * A paragraph that opens with a single-dollar formula running over several
 * lines, kept whole. Agents write display math that way, with `=` on a line of
 * its own (feedback issue #20), and a lone `=` or `-` under a line is a setext
 * underline, so the block pass made headings of the formula's lines before
 * `mathInline` could see them. A line starting `- ` or `1. ` broke it into a
 * list the same way. What counts as a formula is `mathInline`'s rule, so a
 * paragraph led by a price is not held together. Past the closing `$` the
 * paragraph goes on as any other would, so it renders as it would have had
 * the formula's lines not looked like block syntax.
 */
function mathParagraph(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false;
  const first = blockLine(state, startLine);
  if (!first.startsWith("$") || first.startsWith("$$")) return false;

  // The closer is looked for up to a blank line, where TeX would refuse it too.
  let stop = startLine + 1;
  while (stop < endLine && !state.isEmpty(stop) && state.sCount[stop] >= state.blkIndent) stop += 1;
  const text = state.getLines(startLine, stop, state.blkIndent, false).trimStart();
  const formula = singleDollar(text, 0, text.length);
  if (!formula) return false;
  const last = startLine + text.slice(0, formula.end).split("\n").length - 1;
  // Closed on its first line, the formula has no lines for a block to take.
  if (last === startLine) return false;
  if (silent) return true;

  // What markdown-it's paragraph rule does from here: lines run on until a
  // blank one or one that a list, quote, fence or the like may interrupt.
  const terminators = state.md.block.ruler.getRules("paragraph");
  const parentType = state.parentType;
  state.parentType = "paragraph";
  let next = last + 1;
  for (; next < endLine && !state.isEmpty(next); next += 1) {
    if (state.sCount[next] - state.blkIndent > 3 || state.sCount[next] < 0) continue;
    if (terminators.some((rule) => rule(state, next, endLine, true))) break;
  }
  state.parentType = parentType;

  const open = state.push("paragraph_open", "p", 1);
  open.map = [startLine, next];
  const inline = state.push("inline", "", 0);
  inline.content = state.getLines(startLine, next, state.blkIndent, false).trim();
  inline.map = [startLine, next];
  inline.children = [];
  state.push("paragraph_close", "p", -1);
  state.line = next;
  return true;
}

/**
 * A spaced `$ … $` that is a paragraph of its own, turned into the display
 * block a `$$ … $$` there would be. An agent that sets a formula on its own
 * line between two sentences means it to be displayed (feedback issue #19), and
 * as inline math it sat at the left margin with its fractions shrunk, beside
 * centred `$$` formulas. Whether the dollars are spaced is only known once the
 * inline rules have read them, so this runs after them, before the blocks are
 * anchored. A tight `$x$` on its own line stays inline, as in TeX and Pandoc,
 * and so does a list item's formula, which belongs beside its bullet.
 */
function spacedMathDisplay(state: StateCore): void {
  const tokens = state.tokens;
  let listItems = 0;
  for (let i = 0; i + 2 < tokens.length; i += 1) {
    const [open, inline, close] = tokens.slice(i, i + 3);
    if (open.type === "list_item_open") listItems += 1;
    if (open.type === "list_item_close") listItems -= 1;
    if (listItems || open.type !== "paragraph_open" || close.type !== "paragraph_close") continue;
    const [only, ...rest] = inline.children ?? [];
    if (rest.length || only?.type !== "math_inline" || !only.meta?.spaced) continue;
    const token = new state.Token("math_block", "math", 0);
    token.block = true;
    token.content = only.content;
    token.markup = only.markup;
    token.map = open.map;
    token.level = open.level;
    tokens.splice(i, 3, token);
  }
}

/**
 * KaTeX's HTML for one formula. A formula KaTeX cannot parse comes back as its
 * own source in red, with the error as a tooltip, rather than failing the page.
 * `trust` stays off, so `\href`, `\url` and `\includegraphics` are refused the
 * same way: the content is anyone's, and the viewer allows it no raw HTML.
 * `strict: "ignore"` stops a warning per formula in the server log for things
 * KaTeX renders fine, such as Unicode in math mode.
 */
function typeset(md: MarkdownIt, tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex, { displayMode, throwOnError: false, strict: "ignore" });
  } catch {
    // throwOnError only covers parse errors; anything else still throws.
    return `<span class="katex-error">${md.utils.escapeHtml(tex)}</span>`;
  }
}

/**
 * Rewrite a portable `_assets/…` reference to the current page's space-scoped
 * asset URL (`/<spaceKey>/_assets/…`). Absolute/external/anchor URLs and any
 * target not beginning with `_assets/` are returned unchanged.
 */
function rewriteAssetUrl(url: string, spaceKey: string): string {
  if (!spaceKey || !url.startsWith("_assets/")) return url;
  return `/${spaceKey}/${url}`;
}

/** Whether an image's portable target is an HTML widget in the page's own `_assets/`. */
function isWidgetSrc(src: string): boolean {
  return src.startsWith("_assets/") && isWidgetName(src.replace(/[?#].*$/, ""));
}

/** A percent-encoded path as it reads, or as it is when it does not decode. */
function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Mark each paragraph that holds one widget and nothing else, which renders
 * as a figure rather than a paragraph. A paragraph a tight list hides draws no
 * element of its own to turn into one, so its widget is a plain frame.
 */
function markWidgetFigures(state: StateCore): void {
  const tokens = state.tokens;
  for (let i = 0; i + 2 < tokens.length; i += 1) {
    const [open, inline, close] = [tokens[i], tokens[i + 1], tokens[i + 2]];
    if (open.type !== "paragraph_open" || open.hidden || inline.type !== "inline" || close.type !== "paragraph_close") {
      continue;
    }
    const parts = (inline.children ?? []).filter(
      (child) => child.type !== "softbreak" && !(child.type === "text" && !child.content.trim())
    );
    const image = parts.length === 1 && parts[0].type === "image" ? parts[0] : null;
    if (!image || !isWidgetSrc(image.attrGet("src") ?? "")) continue;
    for (const token of [open, close, image]) token.meta = { ...(token.meta ?? {}), widgetFigure: true };
  }
}

/**
 * Wrap a markdown-it render rule so a named attribute (`src`/`href`) is passed
 * through {@link rewriteAssetUrl} before the default renderer runs. Preserves
 * any previously installed rule and falls back to `renderToken`.
 */
function rewriteAttr(md: MarkdownIt, rule: string, attr: string, spaceKey: string): void {
  if (!spaceKey) return;
  const rules = md.renderer.rules;
  const previous = rules[rule];
  rules[rule] = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const index = token.attrIndex(attr);
    if (index >= 0 && token.attrs) {
      token.attrs[index][1] = rewriteAssetUrl(token.attrs[index][1], spaceKey);
    }
    return previous
      ? previous(tokens, idx, options, env, self)
      : self.renderToken(tokens, idx, options);
  };
}

/**
 * Opening marker of a note comment, at the start of its own line. `flux:note`
 * is the pre-rename spelling, still accepted on read -- see notes.ts.
 */
const NOTE_OPEN_RE = /^<!--[ \t]*(?:kb25|flux):note\b/;

/** A line's content with the block indent and any blockquote markers stripped. */
function blockLine(state: StateBlock, line: number): string {
  return state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
}

/**
 * `<!-- kb25:note … -->` comments, the on-disk form of an inline note.
 *
 * With `html: false` markdown-it's own `html_block` rule bails out, so without
 * this the comment would render as visible escaped text — and worse, its
 * `> quoted selection` line would start a blockquote that swallows the rest of
 * the note. This claims the whole comment and renders nothing in its place.
 * Every other HTML comment still renders escaped, so this is a carve-out for
 * our own syntax rather than a relaxation of `html: false`.
 *
 * Registered first in the block chain rather than merely before `paragraph`:
 * `lheading` inspects the following line for a setext underline before it
 * consults any terminator rule, so a note whose text contains a `---` line
 * would otherwise be parsed as an `<h2>`. `table` looks ahead similarly.
 *
 * An unterminated comment is left alone deliberately. Consuming to EOF (what
 * `html_block` does) would blank the rest of the page and strip every anchor
 * below it with nothing on screen to explain why; falling through to
 * `paragraph` shows the broken marker as text, which is loud and local.
 */
function kb25Note(
  state: StateBlock,
  startLine: number,
  endLine: number,
  silent: boolean
): boolean {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false; // indented code

  const first = blockLine(state, startLine);
  if (first.charCodeAt(0) !== 0x3c /* < */) return false;
  if (!NOTE_OPEN_RE.test(first)) return false;

  let lastLine = -1;
  if (first.includes("-->")) {
    lastLine = startLine;
  } else {
    for (let line = startLine + 1; line < endLine; line += 1) {
      if (blockLine(state, line).trim() === "-->") {
        lastLine = line;
        break;
      }
    }
  }
  // Checked before the `silent` return so both modes agree on what is a note;
  // otherwise a malformed one could terminate a paragraph the non-silent pass
  // then declines to consume.
  if (lastLine < 0) return false;
  if (silent) return true;

  const token = state.push("kb25_note", "", 0);
  token.map = [startLine, lastLine + 1];
  state.line = lastLine + 1;
  return true;
}

/**
 * `:::details Title` … `:::`, a collapsible section (feedback #30): the title
 * shows, and what is between the lines opens on a click. Drawn as the
 * browser's own `<details>`, so it needs no script, follows the theme, and its
 * text stays in the page, for search and for notes.
 *
 * The section is one top-level block, so a note left inside it is pinned to
 * the section, as one left in a list is pinned to the list. A `:::` line in a
 * code block inside it is text, a `:::name` line opens a section nested in it,
 * and a section left unclosed runs to the end of the page, as a fence does,
 * rather than swallowing nothing or losing what follows.
 */
const DETAILS_OPEN_RE = /^:::[ \t]*details(?:[ \t]+(.*?))?[ \t]*$/;
const CONTAINER_OPEN_RE = /^:::[ \t]*[A-Za-z]/;
const CONTAINER_CLOSE_RE = /^:::[ \t]*$/;

/**
 * Where a `:::name` block that opens at `startLine` ends: the `:::` line at its
 * own depth, past any nested `:::name` blocks and fenced code, or the line its
 * enclosing block (a list item, say) ends at, or the end of the page. `split`
 * also collects the lines at its own depth that match it, such as `@tab`.
 */
function scanContainer(
  state: StateBlock,
  startLine: number,
  endLine: number,
  split?: RegExp,
): { end: number; closed: boolean; splits: number[] } {
  const splits: number[] = [];
  let nextLine = startLine + 1;
  let depth = 0;
  let fence = "";
  for (; nextLine < endLine; nextLine += 1) {
    // Outdented below the block it sits in (a list item, say): it ends there.
    if (!state.isEmpty(nextLine) && state.sCount[nextLine] < state.blkIndent) break;
    const text = blockLine(state, nextLine);
    if (fence) {
      const close = FENCE_RE.exec(text);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length && !close[2].trim()) fence = "";
      continue;
    }
    if (state.sCount[nextLine] - state.blkIndent >= 4) continue;
    const opening = FENCE_RE.exec(text);
    if (opening) {
      fence = opening[1];
      continue;
    }
    if (CONTAINER_CLOSE_RE.test(text)) {
      if (depth === 0) return { end: nextLine, closed: true, splits };
      depth -= 1;
    } else if (CONTAINER_OPEN_RE.test(text)) {
      depth += 1;
    } else if (depth === 0 && split?.test(text)) {
      splits.push(nextLine);
    }
  }
  return { end: nextLine, closed: false, splits };
}

/** A one-line title: an inline token markdown-it fills in at the inline stage. */
function pushTitle(state: StateBlock, tag: string, type: string, line: number, title: string, cls?: string): void {
  const open = state.push(`${type}_open`, tag, 1);
  open.block = true;
  open.map = [line, line + 1];
  if (cls) open.attrSet("class", cls);
  const inline = state.push("inline", "", 0);
  inline.content = title;
  inline.map = [line, line + 1];
  inline.children = [];
  state.push(`${type}_close`, tag, -1).block = true;
}

function kb25Details(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false; // indented code
  const open = DETAILS_OPEN_RE.exec(blockLine(state, startLine));
  if (!open) return false;
  if (silent) return true;

  const { end: nextLine, closed } = scanContainer(state, startLine, endLine);
  const title = (open[1] ?? "").trim() || "Details";
  const oldParent = state.parentType;
  const oldLineMax = state.lineMax;
  state.parentType = "kb25_details" as typeof state.parentType;
  state.lineMax = nextLine;

  const opener = state.push("kb25_details_open", "details", 1);
  opener.block = true;
  opener.markup = ":::";
  opener.info = title;
  opener.map = [startLine, closed ? nextLine + 1 : nextLine];
  opener.attrSet("class", "details-block");

  pushTitle(state, "summary", "kb25_summary", startLine, title);

  state.md.block.tokenize(state, startLine + 1, nextLine);

  const closer = state.push("kb25_details_close", "details", -1);
  closer.block = true;
  closer.markup = ":::";

  state.parentType = oldParent;
  state.lineMax = oldLineMax;
  state.line = closed ? nextLine + 1 : nextLine;
  return true;
}

/**
 * `:::tabs` … `:::`, versions of one thing side by side under tabs (feedback
 * #30): each `@tab Title` line starts a panel, and the reader picks which one
 * shows. The panels are rendered one after another, each under its title, and
 * the page's script (views/blocks.ts) turns the titles into a row of tabs, so a
 * page without it, and a printed page, still shows every panel with its title.
 *
 * `:::columns` … `:::`, things to read side by side (feedback #30): each `@col`
 * line, with an optional title, starts a column. The stylesheet sets them in a
 * row, and stacks them where the page is too narrow for them.
 *
 * In both, anything before the first split line stays above the panels. Like
 * `:::details`, each is one top-level block for notes, and nests.
 */
interface SplitBlock {
  open: RegExp;
  split: RegExp;
  type: string;
  block: string;
  panel: string;
  label: string;
  /** The title of a split line that gives none, or null for no title. */
  untitled: (index: number) => string | null;
}

function splitBlockRule(kind: SplitBlock) {
  return (state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean => {
    if (state.sCount[startLine] - state.blkIndent >= 4) return false; // indented code
    if (!kind.open.test(blockLine(state, startLine))) return false;
    if (silent) return true;

    const { end: nextLine, closed, splits } = scanContainer(state, startLine, endLine, kind.split);
    const oldParent = state.parentType;
    const oldLineMax = state.lineMax;
    state.parentType = kind.type as typeof state.parentType;
    state.lineMax = nextLine;

    const opener = state.push(`${kind.type}_open`, "div", 1);
    opener.block = true;
    opener.markup = ":::";
    opener.map = [startLine, closed ? nextLine + 1 : nextLine];
    opener.attrSet("class", kind.block);

    state.md.block.tokenize(state, startLine + 1, splits[0] ?? nextLine);
    splits.forEach((line, index) => {
      const panel = state.push(`${kind.type}_panel_open`, "section", 1);
      panel.block = true;
      panel.map = [line, splits[index + 1] ?? nextLine];
      panel.attrSet("class", kind.panel);
      const title = (kind.split.exec(blockLine(state, line))?.[1] ?? "").trim() || kind.untitled(index);
      if (title) pushTitle(state, "div", `${kind.type}_label`, line, title, kind.label);
      state.md.block.tokenize(state, line + 1, splits[index + 1] ?? nextLine);
      state.push(`${kind.type}_panel_close`, "section", -1).block = true;
    });

    const closer = state.push(`${kind.type}_close`, "div", -1);
    closer.block = true;
    closer.markup = ":::";

    state.parentType = oldParent;
    state.lineMax = oldLineMax;
    state.line = closed ? nextLine + 1 : nextLine;
    return true;
  };
}

const kb25Tabs = splitBlockRule({
  open: /^:::[ \t]*tabs[ \t]*$/,
  split: /^@tab(?:[ \t]+(.*?))?[ \t]*$/,
  type: "kb25_tabs",
  block: "tabs-block",
  panel: "tabs-panel",
  label: "tabs-label",
  untitled: (index) => `Tab ${index + 1}`,
});

const kb25Columns = splitBlockRule({
  open: /^:::[ \t]*columns[ \t]*$/,
  split: /^@col(?:[ \t]+(.*?))?[ \t]*$/,
  type: "kb25_columns",
  block: "columns-block",
  panel: "columns-col",
  label: "columns-label",
  untitled: () => null,
});

/**
 * Where `kb25_table_pipes` parks the untouched source for `kb25_anchor`. On
 * `state.env` rather than a closure variable so nested or repeated renders on
 * one renderer can't read each other's source.
 */
const RAW_SRC = "kb25RawSrc";

/** The source as `md.render` received it, before `kb25_table_pipes` ran. */
function rawSource(state: StateCore): string {
  const raw = (state.env as Record<string, unknown> | undefined)?.[RAW_SRC];
  return typeof raw === "string" ? raw : state.src;
}

/** Source position of a rendered block, so the write path can find it again. */
export interface SourceBlock {
  /** 0-based start line within the body. */
  line: number;
  /** Fingerprint of the block's source, matching its `data-src-hash`. */
  hash: string;
}

/**
 * A short digest of a block's source lines. Only used to detect that a page
 * changed under a note being written, so eight hex characters is plenty.
 */
function blockHash(lines: string[]): string {
  return createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 8);
}

/** Top-level block-open tokens carrying a source map, in document order. */
function anchorTokens(tokens: Token[]): Token[] {
  // `state.push` decrements the level before stamping a closer, so `*_close`
  // tokens also report level 0 — hence the explicit `nesting` test.
  return tokens.filter(
    (t) => t.level === 0 && t.nesting >= 0 && t.map !== null && t.type !== "kb25_note"
  );
}

/**
 * Every line occupied by a note comment, at any nesting depth. Excluded from
 * block hashes below, so that leaving a note *inside* a list or blockquote
 * doesn't invalidate the enclosing block's own anchor. (A note placed before a
 * block already falls outside that block's map.)
 */
function noteLines(tokens: Token[]): Set<number> {
  const lines = new Set<number>();
  for (const token of tokens) {
    if (token.type !== "kb25_note" || !token.map) continue;
    for (let line = token.map[0]; line < token.map[1]; line += 1) lines.add(line);
  }
  return lines;
}

/** The source lines a block covers, minus any note comments nested inside it. */
function sourceOf(lines: string[], map: [number, number], notes: Set<number>): string[] {
  const out: string[] = [];
  for (let line = map[0]; line < map[1]; line += 1) {
    if (!notes.has(line)) out.push(lines[line]);
  }
  // A block's map can run past its last line of content (a list's does), so
  // trailing blanks are dropped: whether a block is followed by one blank line
  // or two is not part of what makes it that block.
  while (out.length && out[out.length - 1].trim() === "") out.pop();
  return out;
}

/**
 * Stamp every top-level block with the source position it came from, and with
 * the ids of the notes attached to it.
 *
 * Line numbers are relative to the string handed to `md.render()` — the page
 * body, frontmatter already stripped — because the transforms markdown-it runs
 * first (`normalize`, and our own `kb25_table_pipes`) rewrite characters within
 * a line without changing the line count.
 *
 * A note attaches to the block that *contains* it if it was written inside one
 * (a note in a list item annotates the whole list), otherwise to the first
 * block that starts after it. A note trailing the last block falls back to that
 * block, so a note is never rendered invisible.
 */
function kb25Anchor(state: StateCore): void {
  // The source as it is on disk, not as `kb25_table_pipes` rewrote it: these
  // hashes have to match the ones `sourceBlocks` computes from the stored body.
  const src = rawSource(state);
  const lines = src.split("\n");
  const notes = noteLines(state.tokens);
  const blocks = anchorTokens(state.tokens);
  const attached = new Map<Token, string[]>();

  for (const note of parseNotes(src)) {
    const target =
      blocks.find((t) => t.map![0] <= note.line && note.line < t.map![1]) ??
      blocks.find((t) => t.map![0] > note.line) ??
      blocks[blocks.length - 1];
    if (!target) continue;
    const ids = attached.get(target);
    if (ids) ids.push(note.id);
    else attached.set(target, [note.id]);
  }

  for (const token of blocks) {
    const anchor = {
      line: token.map![0],
      hash: blockHash(sourceOf(lines, token.map!, notes)),
      notes: attached.get(token) ?? [],
    };
    if (token.type === "fence") {
      // The default fence renderer hangs `token.attrs` off the inner <code>,
      // and the mermaid override below builds its <pre> by hand, so the fence
      // renderer emits these itself.
      token.meta = { ...(token.meta ?? {}), anchor };
      continue;
    }
    token.attrSet("data-src-line", String(anchor.line));
    token.attrSet("data-src-hash", anchor.hash);
    if (anchor.notes.length) token.attrSet("data-kb25-notes", anchor.notes.join(" "));
  }
}

/**
 * Give every heading a stable `id` so it can be linked to directly.
 *
 * "Anchor" already means something else in this file — `kb25Anchor` above stamps
 * the *source* position a block came from, for the notes feature — so everything
 * to do with heading links is called a section instead.
 *
 * The slug comes from the inline token's raw `.content` rather than the rendered
 * HTML, so markup in a heading (`## \`api.foo\` is *gone*`) contributes its text
 * and not its tags. The id is also stashed on the matching `heading_close` token,
 * which is where the renderer hangs the copy affordance.
 */
function kb25Section(state: StateCore): void {
  const tokens = state.tokens;
  const heads: { open: Token; close?: Token; inline: Token; pin: string | null }[] = [];
  const pinned = new Set<string>();

  // First pass: find the headings and take their pins off, collecting the pinned
  // ids before any derived slug is handed out.
  for (let i = 0; i < tokens.length; i += 1) {
    const open = tokens[i];
    if (open.type !== "heading_open") continue;
    const inline = tokens[i + 1];
    if (!inline || inline.type !== "inline") continue;

    const pin = stripSectionPin(inline);
    if (pin) pinned.add(pin);

    let close: Token | undefined;
    for (let j = i + 2; j < tokens.length; j += 1) {
      if (tokens[j].type === "heading_close" && tokens[j].level === open.level) {
        close = tokens[j];
        break;
      }
    }
    heads.push({ open, close, inline, pin });
  }

  // Second pass: assign. A pin outranks a derived slug — it is a promise to
  // whatever already links there, and letting an earlier heading claim the name
  // first would quietly demote the pin to `-2` and break that promise.
  const taken = new Set<string>(RESERVED_SECTION_IDS);
  const sections: Section[] = [];
  for (const head of heads) {
    // A second heading pinned to the same id loses it and falls back to its
    // text, rather than silently shadowing the first.
    const id =
      head.pin && !taken.has(head.pin)
        ? reserveSectionId(taken, head.pin)
        : reserveSectionId(taken, headingSlug(head.inline.content) || SECTION_FALLBACK, pinned);

    head.open.attrSet("id", id);
    const text = inlineText(head.inline);
    if (head.close) {
      head.close.meta = { ...(head.close.meta ?? {}), sectionId: id, sectionText: text };
    }
    sections.push({
      level: Number(head.open.tag.slice(1)),
      text,
      anchor: id,
      line: head.open.map?.[0] ?? 0,
    });
  }

  // Parked here rather than re-derived by the caller, so the page's table of
  // contents and the HTML it indexes can only ever come from one pass.
  (state.env as Record<string, unknown>).kb25Sections = sections;
}

/**
 * Take an explicit `{#pin}` off a heading — out of the slug source and out of
 * the text the reader sees — and return the id it named.
 *
 * Detection reads `inline.content`, the heading's source before `typographer`
 * touched it, so the id is exactly what the author typed. The strip against the
 * rendered children has to be looser, because by then `{#a--b}` has become
 * `{#a–b}` and the strict pattern would slide off it, leaving the pin on screen.
 */
function stripSectionPin(inline: Token): string | null {
  const match = SECTION_PIN.exec(inline.content);
  if (!match) return null;
  inline.content = inline.content.replace(SECTION_PIN, "");

  const children = inline.children ?? [];
  for (let i = children.length - 1; i >= 0; i -= 1) {
    const child = children[i];
    if (child.type === "softbreak" || child.type === "hardbreak") continue;
    // Only the last rendered child can hold the pin. If it is a code span or a
    // link there is nothing to strip — the strict pattern would not have matched
    // the raw content either, since that ends in a backtick or a paren.
    if (child.type === "text") {
      child.content = child.content.replace(SECTION_PIN_RENDERED, "");
    }
    break;
  }
  return match[1].toLowerCase();
}

/**
 * A heading as the reader sees it: inline markup resolved away, tags dropped.
 *
 * The slug is taken from the raw source, but the rail and the MCP payload show
 * this text to a person — raw source would put literal backticks and asterisks
 * in front of them, and would join a setext heading's two lines with a newline.
 *
 * `heading` adds what a heading, and a search excerpt (`plainText`), wants and
 * `locateQuote` does not: an image's alt text, and a formula's TeX, the nearest
 * plain text to it. Neither is text a note's quote could ever be highlighted in
 * — alt text reaches the browser as an attribute, and KaTeX draws a formula
 * rather than writing out its source.
 */
function inlineText(token: Token, heading = true): string {
  let out = "";
  for (const child of token.children ?? []) {
    if (child.type === "text" || child.type === "code_inline") out += child.content;
    else if (child.type === "softbreak" || child.type === "hardbreak") out += " ";
    else if (child.type === "image" && heading) out += child.content; // alt text
    else if (child.type === "math_inline" && heading) out += child.content;
  }
  return out.replace(/\s+/g, " ").trim();
}

/** One heading of a page, addressable by its `anchor`. */
export interface Section {
  /** 1–6, matching the `<h*>` level. */
  level: number;
  /** The heading's plain text, with any `{#pin}` already removed. */
  text: string;
  /** The URL fragment that scrolls to it, without the leading `#`. */
  anchor: string;
  /** 0-based start line within the body. */
  line: number;
}

/**
 * The headings of a body, with the anchors the renderer gives them.
 *
 * Shaped like `sourceBlocks` below, and for the same reason: the MCP server has
 * to report anchors that the rendered page will actually have. Running the real
 * parser is what guarantees that — the ids come from the same core rule, and
 * `# comments` inside fenced code are excluded for free.
 */
export function extractSections(body: string): Section[] {
  // Built once: `kb_search` asks for this per hit, and a fresh MarkdownIt drags
  // the whole highlight.js wiring up with it. The rule is stateless — every id
  // is reserved against a set created inside the pass — so one instance is safe
  // to reuse across bodies.
  sharedParser ??= createRenderer(() => undefined);
  const env: Record<string, unknown> = {};
  sharedParser.parse(body.replace(/\r\n?/g, "\n"), env);
  return (env.kb25Sections as Section[] | undefined) ?? [];
}

/** One renderer for the readers that only parse a body, built on first use. */
let sharedParser: MarkdownIt | undefined;

/** A ```mermaid fence, which a page draws as a diagram rather than showing as code. */
function isMermaidFence(token: Token): boolean {
  return token.type === "fence" && token.info.trim().split(/\s+/)[0] === "mermaid";
}

/**
 * How many Mermaid diagrams a body draws. The real parser finds its fences, so
 * a diagram in a list or a quote counts, and a ```mermaid quoted inside a
 * longer fence, or in an indented code block, shows as code and does not.
 */
export function countDiagrams(body: string): number {
  sharedParser ??= createRenderer(() => undefined);
  return sharedParser.parse(body.replace(/\r\n?/g, "\n"), {}).filter(isMermaidFence).length;
}

/**
 * A body's text as a reader sees it, for a search excerpt: the words of its
 * headings, paragraphs, lists and table cells, and the code of its code
 * blocks, in reading order with whitespace collapsed. Markup resolves the way
 * the page renders it, so a link reads as its text and a `[[link]]` as the
 * title it shows, which is why this takes the page's slug and the KB's
 * resolvers, as `createRenderer` does. A Mermaid diagram and a display formula
 * have no text to read and are left out; a formula in a sentence reads as its
 * TeX, as in a heading (`inlineText`).
 *
 * The typographer stays off, so quotes and dashes are the ones the source has.
 * Search matches the source, and a query typed with a straight apostrophe has
 * to find its place in the excerpt to be highlighted there.
 */
export function plainText(
  body: string,
  resolveTitle: (slug: string) => string | undefined = () => undefined,
  currentSlug = "",
  resolveIdSlug: (id: string) => string | undefined = () => undefined
): string {
  const md = createRenderer(resolveTitle, currentSlug, resolveIdSlug).set({ typographer: false });
  const parts: string[] = [];
  for (const token of md.parse(body.replace(/\r\n?/g, "\n"), {})) {
    if (token.type === "inline") parts.push(inlineText(token));
    else if (token.type === "code_block") parts.push(token.content);
    else if (token.type === "fence" && !isMermaidFence(token)) parts.push(token.content);
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/** A block anchor as attributes, for renderers that build their own open tag. */
function anchorAttrs(md: MarkdownIt, token: Token): string {
  const anchor = (token.meta as { anchor?: { line: number; hash: string; notes: string[] } })
    ?.anchor;
  if (!anchor) return "";
  let out = ` data-src-line="${anchor.line}" data-src-hash="${md.utils.escapeHtml(anchor.hash)}"`;
  if (anchor.notes.length) {
    out += ` data-kb25-notes="${md.utils.escapeHtml(anchor.notes.join(" "))}"`;
  }
  return out;
}

/**
 * The top-level blocks of a body, with the same line anchors and fingerprints
 * the renderer stamps into the HTML. The note write path uses this to confirm
 * the block a note is aimed at is still the one the reader was looking at.
 */
export function sourceBlocks(body: string): SourceBlock[] {
  const md = createRenderer(() => undefined);
  // Hash the same normalized text the renderer sees, so the two always agree.
  const src = body.replace(/\r\n?/g, "\n");
  const tokens = md.parse(src, {});
  const lines = src.split("\n");
  const notes = noteLines(tokens);
  return anchorTokens(tokens).map((token) => ({
    line: token.map![0],
    hash: blockHash(sourceOf(lines, token.map!, notes)),
  }));
}

/** Where a quoted phrase sits in a body, or why it could not be pinned down. */
export type QuoteLocation =
  | { ok: true; line: number; quote: string }
  | { ok: false; reason: "empty" | "not-found" }
  | { ok: false; reason: "ambiguous"; blocks: number };

/**
 * Fold the punctuation the typographer rewrites but a writer types plainly, so a
 * quote copied with an ASCII apostrophe still matches the curly one on the page.
 *
 * Length-preserving on purpose: the match offset is used to slice the block's own
 * text, and a fold that changed the length would slice the wrong window. That
 * rules out dashes and ellipses — `--` is two characters and `\u2013` is one — but
 * those need no folding here, because `parseInline` converts them on the quote's
 * side exactly as `parse` did on the page's.
 */
function foldPunctuation(value: string): string {
  return value.replace(/[\u2018\u2019\u201a\u201b]/g, "'").replace(/[\u201c-\u201f]/g, '"');
}

/**
 * Every top-level block of a body, with the text a reader sees in it.
 *
 * This has to be the string the *browser* would build: `markQuote` indexes the
 * block's text nodes with runs of whitespace collapsed, which is what joining
 * each inline token's text with one space reproduces — markdown-it emits a
 * newline between `</li>` and `<li>`, and the DOM collapses it to a space.
 *
 * Blocks come from `anchorTokens`, the same list `sourceBlocks` reports, so a
 * line found here always names a block the note machinery can anchor to. A note
 * comment contributes nothing: its token carries a map but no content.
 */
function blockTexts(md: MarkdownIt, body: string): { line: number; text: string }[] {
  const src = body.replace(/\r\n?/g, "\n");
  const tokens = md.parse(src, {});
  const anchors = new Set(anchorTokens(tokens));
  const blocks: { line: number; parts: string[] }[] = [];

  for (const token of tokens) {
    if (anchors.has(token)) blocks.push({ line: token.map![0], parts: [] });
    const current = blocks[blocks.length - 1];
    if (!current) continue;
    if (token.type === "inline") {
      current.parts.push(inlineText(token, false));
    } else if (token.type === "fence" || token.type === "code_block") {
      // A mermaid fence's text belongs to the diagram, and `markQuote` steps
      // around those nodes, so a quote there could only ever read as drifted.
      if (!isMermaidFence(token)) current.parts.push(token.content);
    }
  }

  return blocks.map((block) => ({ line: block.line, text: normalizeQuote(block.parts.join(" ")) }));
}

/**
 * Find the block a quoted phrase sits in, so a note can be anchored to it.
 *
 * The browser reports the block it was looking at by line and fingerprint; an
 * agent writing over MCP has neither, only the words. So both sides go through
 * the real parser here — the body through `parse`, the quote through
 * `parseInline` — and markup, entities and the typographer resolve identically
 * on each: `**the rolling restart** script` finds the block that reads "the
 * rolling restart script".
 *
 * The quote that comes back is sliced out of the block's own text rather than
 * echoed from the argument, so what gets stored is a verbatim substring of what
 * `markQuote` will search: a note written this way cannot be born drifted.
 *
 * A phrase found in more than one block is refused rather than resolved to the
 * first of them. A note on the wrong paragraph is worse than a refusal the
 * caller can do something about.
 */
export function locateQuote(body: string, quote: string): QuoteLocation {
  // One instance, kept for the same reason `extractSections` keeps one: a fresh
  // MarkdownIt drags the whole highlight.js wiring up with it, and parsing is
  // stateless, so it is safe to reuse across bodies.
  quoteRenderer ??= createRenderer(() => undefined);
  const inline = quoteRenderer.parseInline(quote.replace(/\r\n?/g, "\n"), {})[0];
  const want = inline ? inlineText(inline, false) : "";
  // Empty covers a quote that was only markup ("****"), which has no words to
  // find even though the caller sent characters.
  if (!want) return { ok: false, reason: "empty" };

  const folded = foldPunctuation(want);
  const hits = blockTexts(quoteRenderer, body).filter((block) =>
    foldPunctuation(block.text).includes(folded)
  );
  if (!hits.length) return { ok: false, reason: "not-found" };
  if (hits.length > 1) return { ok: false, reason: "ambiguous", blocks: hits.length };

  const at = foldPunctuation(hits[0].text).indexOf(folded);
  return { ok: true, line: hits[0].line, quote: hits[0].text.slice(at, at + want.length) };
}

let quoteRenderer: MarkdownIt | undefined;

/**
 * Create a markdown renderer.
 * @param resolveTitle maps a slug to a page title, so [[wiki-links]] can show
 *                     the target page's real title. A slug that maps to a
 *                     title is also treated as an existing page.
 * @param currentSlug  the slug of the page being rendered, used to resolve
 *                     relative [[wiki-link]] targets within the same space.
 * @param resolveIdSlug maps a stable page id to its current slug, so an
 *                     `[[id:<id>]]` link resolves to the page's live location
 *                     even after it has been moved or renamed.
 * @param isArchived   whether a slug is in the archive, so a link to it is
 *                     marked as one (`markArchivedLinks`). Left out, nothing
 *                     is marked.
 */
export function createRenderer(
  resolveTitle: (slug: string) => string | undefined,
  currentSlug = "",
  resolveIdSlug: (id: string) => string | undefined = () => undefined,
  isArchived?: (slug: string) => boolean
): MarkdownIt {
  const md = new MarkdownIt({
    html: false, // don't allow raw HTML from content for safety
    // Only a link written as one, `[text](url)` or `<url>`, is a link. Bare
    // text never becomes one: markdown-it's linkify turned any word.word whose
    // ending is a top-level domain into a link to that site, and in a
    // knowledge base those are columns (`deal.id`, `organization.name`) and
    // files (`README.md`, `setup.py`) (feedback #134).
    linkify: false,
    typographer: true,
    highlight(code, lang) {
      if (lang && hljs.getLanguage(lang)) {
        try {
          return hljs.highlight(code, { language: lang }).value;
        } catch {
          /* fall through to default escaping */
        }
      }
      return ""; // markdown-it will escape & wrap in <pre><code>
    },
  });

  // ```mermaid fences become a container the client-side Mermaid library finds
  // and replaces with an SVG diagram, instead of a highlighted code block. The
  // default fence renderer (which drives the `highlight` callback above) still
  // handles every other language, so normal code blocks are unaffected.
  const defaultFence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const html =
      isMermaidFence(token)
        ? // Mermaid reads the element's textContent, so escape for valid HTML;
          // the browser decodes it back to the raw diagram source before
          // Mermaid runs.
          `<pre class="mermaid">${md.utils.escapeHtml(token.content)}</pre>\n`
        : defaultFence(tokens, idx, options, env, self);
    // Both branches open with `<pre`. The note anchor goes there rather than
    // through attrSet, which would put it on the inner <code> — not the element
    // the reader selects text in or the pin is positioned against.
    const anchor = anchorAttrs(md, token);
    return anchor && html.startsWith("<pre") ? `<pre${anchor}${html.slice(4)}` : html;
  };

  // A table wider than the column scrolls sideways inside .table-scroll rather
  // than widening the page. The note anchor moves out to .table-wrap, around
  // the scroller, because a note's pin hangs in the gutter to the block's left
  // and anything inside a scroller is clipped to it.
  md.renderer.rules.table_open = (tokens, idx, _options, _env, self) =>
    `<div class="table-wrap"${self.renderAttrs(tokens[idx])}><div class="table-scroll">\n<table>\n`;
  md.renderer.rules.table_close = () => "</table>\n</div></div>\n";

  // Table rows are cut into cells before any inline rule runs, so a wiki-link's
  // `|` has to be escaped in the source or it reads as a cell boundary. Runs
  // ahead of `block` for that reason, and stashes what it was given so the
  // anchors stamped later still fingerprint the body as it is stored.
  md.core.ruler.before("block", "kb25_table_pipes", (state) => {
    if (state.env) (state.env as Record<string, unknown>)[RAW_SRC] = state.src;
    state.src = escapeTableWikiPipes(state.src);
  });

  // Inline notes: consume the comment (see kb25Note for why this is needed at
  // all with html:false) and stamp source anchors onto every top-level block.
  md.block.ruler.before("table", "kb25_note", kb25Note, {
    alt: ["paragraph", "reference", "blockquote", "list"],
  });
  // Collapsible sections, `:::details Title` … `:::` (kb25Details).
  md.block.ruler.before("table", "kb25_details", kb25Details, {
    alt: ["paragraph", "reference", "blockquote", "list"],
  });
  // Tabs, `:::tabs` with an `@tab Title` line per panel … `:::` (kb25Tabs).
  md.block.ruler.before("table", "kb25_tabs", kb25Tabs, {
    alt: ["paragraph", "reference", "blockquote", "list"],
  });
  // Columns, `:::columns` with an `@col Title` line per column … `:::`.
  md.block.ruler.before("table", "kb25_columns", kb25Columns, {
    alt: ["paragraph", "reference", "blockquote", "list"],
  });
  md.core.ruler.push("kb25_anchor", kb25Anchor);
  // After kb25_anchor, so a heading carries both its source position and its id.
  md.core.ruler.push("kb25_section", kb25Section);
  // A newline rather than "": markdown-it relies on block tokens emitting their
  // own separators, and an empty string merges the paragraphs of a tight list
  // that has a note between them.
  md.renderer.rules.kb25_note = () => "\n";

  // A hover affordance after each heading's text that copies the section's
  // reference. It goes here rather than in the left gutter, which `.note-pin`
  // already occupies. `href` is percent-encoded so a non-ASCII anchor resolves;
  // `data-copy-slug` keeps the readable form, because that is what gets pasted.
  const defaultHeadingClose =
    md.renderer.rules.heading_close ??
    ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
  md.renderer.rules.heading_close = (tokens, idx, options, env, self) => {
    const close = defaultHeadingClose(tokens, idx, options, env, self);
    const meta = tokens[idx].meta as { sectionId?: string; sectionText?: string } | undefined;
    const id = meta?.sectionId;
    if (!id) return close;
    const reference = md.utils.escapeHtml(currentSlug ? `${currentSlug}#${id}` : `#${id}`);
    const href = md.utils.escapeHtml("#" + encodeURIComponent(id));
    const label = md.utils.escapeHtml(`Copy link to section: ${meta?.sectionText || id}`);
    // The element is deliberately empty and the "#" is drawn by CSS. A text node
    // here would join the heading's textContent — which is what a reader sweeps
    // up when they drag across a heading to leave a note on it.
    return (
      `<a class="section-link" href="${href}" data-copy-slug="${reference}"` +
      ` data-copy-label="Section link" aria-label="${label}"></a>` +
      close
    );
  };

  // Accept an optional `=WxH` size spec on images (`![alt](pic.png =600x)`),
  // the only way to size an image given `html: false` above.
  md.inline.ruler.at("image", imageWithSize);

  // TeX math (see mathInline and mathBracketInline). A formula is taken whole,
  // so the escape and emphasis rules never see inside it. The block form
  // carries the source anchor like any other top-level block, so a note can sit
  // on an equation.
  md.inline.ruler.before("escape", "math_inline", mathInline);
  md.inline.ruler.before("escape", "math_bracket", mathBracketInline);
  md.block.ruler.after("fence", "math_block", mathBlock, {
    alt: ["paragraph", "reference", "blockquote", "list"],
  });
  // Ahead of `lheading`, which would take a formula's `=` line as an underline.
  md.block.ruler.after("math_block", "math_paragraph", mathParagraph);
  md.core.ruler.after("inline", "math_display", spacedMathDisplay);
  md.renderer.rules.math_inline = (tokens, idx) =>
    typeset(md, tokens[idx].content, isDisplayMath(tokens[idx].markup));
  md.renderer.rules.math_block = (tokens, idx, _options, _env, self) =>
    `<div class="math-block"${self.renderAttrs(tokens[idx])}>` +
    `${typeset(md, tokens[idx].content, true)}</div>\n`;

  // Rewrite relative `_assets/…` references (images and attachment links such
  // as PDFs) to the current page's space, e.g. `_assets/diagram.png` on a `kb25`
  // page → `/kb25/_assets/diagram.png`. Portable across space renames.
  const spaceKey = currentSlug.split("/")[0] ?? "";
  rewriteAttr(md, "image", "src", spaceKey);
  rewriteAttr(md, "link_open", "href", spaceKey);

  // An image of an HTML file in the space's `_assets/` is a widget: a frame
  // showing it sandboxed from `/_embed/…` (views/widgets.ts), sized the way an
  // image is, with `=WxH`, for a start. Alone in its paragraph it is a figure,
  // with the alt text for a caption, and it keeps the paragraph's source
  // anchor, so a note can sit on it. After the rewrite above, so that it
  // reads the portable `_assets/…` form.
  if (spaceKey) {
    md.core.ruler.push("kb25_widget", markWidgetFigures);
    const image = md.renderer.rules.image!;
    md.renderer.rules.image = (tokens, idx, options, env, self) => {
      const token = tokens[idx];
      const src = token.attrGet("src") ?? "";
      if (!isWidgetSrc(src)) return image(tokens, idx, options, env, self);
      const alt = self.renderInlineAsText(token.children ?? [], options, env);
      const attrs: [string, string][] = [
        ["class", "widget-frame"],
        ["src", `/_embed/${encodeURIComponent(spaceKey)}/${src}`],
        ["title", alt || token.attrGet("title") || safeDecode(src.slice("_assets/".length))],
        ["sandbox", "allow-scripts"],
        ["loading", "lazy"],
      ];
      for (const name of ["width", "height"]) {
        const value = token.attrGet(name);
        if (value) attrs.push([name, value]);
      }
      const frame = `<iframe ${attrs.map(([name, value]) => `${name}="${md.utils.escapeHtml(value)}"`).join(" ")}></iframe>`;
      return token.meta?.widgetFigure && alt ? `${frame}<figcaption>${md.utils.escapeHtml(alt)}</figcaption>` : frame;
    };
    const paragraphOpen =
      md.renderer.rules.paragraph_open ??
      ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
    const paragraphClose =
      md.renderer.rules.paragraph_close ??
      ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
    md.renderer.rules.paragraph_open = (tokens, idx, options, env, self) =>
      tokens[idx].meta?.widgetFigure
        ? `<figure class="widget"${self.renderAttrs(tokens[idx])}>`
        : paragraphOpen(tokens, idx, options, env, self);
    md.renderer.rules.paragraph_close = (tokens, idx, options, env, self) =>
      tokens[idx].meta?.widgetFigure ? "</figure>\n" : paragraphClose(tokens, idx, options, env, self);
  }

  // [[slug]] or [[slug|Label]] wiki-links, resolved before normal links.
  md.inline.ruler.before("link", "wikilink", (state, silent) => {
    const start = state.pos;
    if (
      state.src.charCodeAt(start) !== 0x5b /* [ */ ||
      state.src.charCodeAt(start + 1) !== 0x5b
    ) {
      return false;
    }
    const end = state.src.indexOf("]]", start + 2);
    if (end < 0) return false;

    if (!silent) {
      // `\|` is how the alias pipe survives a table cell — written by hand, or
      // by `kb25_table_pipes` above on a line it read as a table row. Cell
      // splitting removes the escape again, so one is only still here when the
      // link turned out not to be in a table after all; either way the label
      // starts after the first pipe, escaped or not.
      const inner = state.src.slice(start + 2, end).replace(/\\\|/g, "|");
      const bar = inner.indexOf("|");
      const withFragment = bar === -1 ? inner : inner.slice(0, bar);
      const label = bar === -1 ? undefined : inner.slice(bar + 1).trim();
      // A `#section` suffix has to come off before the target is resolved —
      // otherwise it is read as part of the page's name and nothing matches.
      // The link text still names the page; use `|Label` to say more.
      const { target: rawTarget, fragment } = splitFragment(withFragment);
      const target = rawTarget.trim();
      const idMatch = /^id:(.+)$/.exec(target);

      if (idMatch) {
        // `[[id:<id>]]` / `[[id:<id>|Label]]` — resolve the stable id to the
        // page's current slug so the link survives moves/renames. An unknown id
        // renders a visibly-broken, non-crashing link rather than throwing.
        const id = idMatch[1].trim();
        const slug = resolveIdSlug(id);
        const open = state.push("link_open", "a", 1);
        if (slug !== undefined) {
          open.attrSet("href", pageHref(slug, fragment));
          open.attrSet("class", "wikilink");
          const t = state.push("text", "", 0);
          t.content = label || resolveTitle(slug) || slug.split("/").pop() || slug;
        } else {
          open.attrSet("href", "/id:" + id + fragmentHref(fragment));
          open.attrSet("class", "wikilink broken");
          const t = state.push("text", "", 0);
          t.content = label || id;
        }
        state.push("link_close", "a", -1);
      } else {
        const slug = resolveWikiTarget(rawTarget, currentSlug, (s) => resolveTitle(s) !== undefined);
        const text = label || resolveTitle(slug) || slug.split("/").pop() || slug;

        const open = state.push("link_open", "a", 1);
        open.attrSet("href", pageHref(slug, fragment));
        open.attrSet("class", "wikilink");
        const t = state.push("text", "", 0);
        t.content = text;
        state.push("link_close", "a", -1);
      }
    }

    state.pos = end + 2;
    return true;
  });

  // The `(archived)` after a link into the archive is drawn by CSS from an
  // empty element, like a heading's `#`: a text node would join the block's
  // textContent, which is what a reader sweeps up to leave a note on it, and
  // the note's quote would then name text the page does not have.
  if (isArchived) {
    md.core.ruler.push("kb25_archived_links", markArchivedLinks(isArchived));
    const linkClose =
      md.renderer.rules.link_close ??
      ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
    md.renderer.rules.link_close = (tokens, idx, options, env, self) => {
      const close = linkClose(tokens, idx, options, env, self);
      return tokens[idx].meta?.archivedLink ? `${close}<span class="archived-mark"></span>` : close;
    };
  }

  // Last, so it judges an image by the address written in the page, before any
  // rule above rewrites it or turns it into a widget.
  showOnlyGalleryImages(md);

  return md;
}

/** A page's address for an image's to be read against; no real address shares its origin. */
const GALLERY_BASE = new URL("http://crescent.invalid/space/page");

/**
 * Whether an image is one of crescent's own: a file in a space's `_assets/`,
 * the images its gallery shows, written `_assets/plot.png` or
 * `/<space>/_assets/plot.png`. The address is read the way a browser reads it,
 * dot segments and all, so `//host`, `\\host`, a tab hidden in a scheme and
 * `/<space>/_assets/../../_instructions` each count as where they lead.
 */
export function isGalleryImageSrc(src: string): boolean {
  try {
    const url = new URL(src, GALLERY_BASE);
    return url.origin === GALLERY_BASE.origin && /^\/[^/]+\/_assets\/[^/]/.test(url.pathname);
  } catch {
    return false;
  }
}

/**
 * Show only crescent's own images, on pages and in chat replies alike.
 * Everything a page or a reply holds is untrusted: a space pulled from
 * elsewhere, a page or a reply an agent wrote after reading the web. An image
 * the browser loads as the page opens sends its address, and whatever was put
 * in it (the text of any page), to wherever it points, with no click. So an
 * image from anywhere but a space's `_assets/` is shown as a link to its
 * address, which leaves it to the reader, and a `data:` image as its alt text.
 * Pages also carry `img-src 'self'` (server/page-policy.ts) behind this.
 */
function showOnlyGalleryImages(md: MarkdownIt): void {
  const image = md.renderer.rules.image!;
  md.renderer.rules.image = (tokens, idx, options, env, self) => {
    const token = tokens[idx];
    const src = token.attrGet("src") ?? "";
    if (isGalleryImageSrc(src)) return image(tokens, idx, options, env, self);
    const alt = md.utils.escapeHtml(self.renderInlineAsText(token.children ?? [], options, env));
    if (/^data:/i.test(src.trim())) return `<span class="outside-image">${alt}</span>`;
    return `<a class="outside-image" href="${md.utils.escapeHtml(src)}">${alt || md.utils.escapeHtml(src)}</a>`;
  };
}

/** One run of a note's words: plain text, or text that stands for a link. */
export interface NoteSegment {
  text: string;
  /** Set when this run is a link, already resolved to the URL it points at. */
  href?: string;
}

/** A note as a page ships it: what was stored, plus its text cut into segments. */
export interface RenderedNote extends Note {
  /**
   * Present only when the note's text actually contains a link — a note without
   * one is drawn from `text` and would gain nothing but payload from a
   * single-element list.
   */
  segments?: NoteSegment[];
}

/**
 * Cut a note's text into plain runs and link runs, so the browser can draw the
 * links in it as links.
 *
 * A note card is built out of `createElement` and text nodes and never
 * `innerHTML`, because a note's words come from a file a person or an agent can
 * write anything into. That rules out shipping rendered HTML, so the parsing
 * happens here and only the pieces travel: the same inline pass the prose gets —
 * which is what resolves `[[id:…]]` to the page's live slug, a `[text](url)`
 * link to its target and an `<https://…>` autolink to a link — flattened to the one
 * thing a card needs. Emphasis and code spans survive as their own text; a
 * popover is not the place to reproduce the page's typography.
 *
 * `spaceKey` scopes a portable `_assets/…` link the way the prose does. The
 * prose rewrite runs inside the renderer, and these tokens never reach it.
 */
export function noteSegments(md: MarkdownIt, text: string, spaceKey = ""): NoteSegment[] {
  const segments: NoteSegment[] = [];
  let href: string | undefined;
  let buffer = "";

  const flush = () => {
    if (buffer) segments.push(href === undefined ? { text: buffer } : { text: buffer, href });
    buffer = "";
  };

  for (const token of md.parseInline(text, {})[0]?.children ?? []) {
    if (token.type === "link_open") {
      flush();
      // markdown-it has already refused a `javascript:` target, so what comes
      // out of here is as safe to put on an <a> as the prose's own links.
      const target = token.attrGet("href");
      href = target === null ? undefined : rewriteAssetUrl(target, spaceKey);
    } else if (token.type === "link_close") {
      flush();
      href = undefined;
    } else if (token.type === "text" || token.type === "code_inline") {
      buffer += token.content;
    } else if (token.type === "softbreak" || token.type === "hardbreak") {
      // The card renders with `pre-wrap`, so the shape the author gave the note
      // is kept rather than collapsed the way a heading's text is.
      buffer += "\n";
    } else if (token.type === "image") {
      buffer += token.content; // alt text
    }
  }
  flush();
  return segments;
}
