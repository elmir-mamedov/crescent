import { test } from "node:test";
import assert from "node:assert/strict";
import {
  countDiagrams,
  createRenderer,
  extractSections,
  headingSlug,
  isGalleryImageSrc,
  locateQuote,
  noteSegments,
  plainText,
  sourceBlocks,
} from "./markdown.js";

/** Render Markdown with a renderer scoped to a representative page slug. */
const render = (src: string) =>
  createRenderer(() => undefined, "kb25/page").render(src);

test("```mermaid fences render as a Mermaid container, not a code block", () => {
  const html = render("```mermaid\nflowchart LR\n  a --> b\n```\n");
  // Emitted as a container the client-side Mermaid library picks up. Matched on
  // the class alone because every top-level block also carries a note anchor —
  // and `class="mermaid"` is the exact substring layout() looks for to decide
  // whether to ship the Mermaid loader.
  assert.match(html, /<pre[^>]* class="mermaid">/);
  assert.match(html, /flowchart LR/);
  // Not a highlighted code block.
  assert.doesNotMatch(html, /language-mermaid/);
  assert.doesNotMatch(html, /<code/);
});

test("mermaid diagram source is HTML-escaped inside the container", () => {
  const html = render('```mermaid\nflowchart LR\n  a["x<br/>y"]\n```\n');
  // Escaped for valid HTML; the browser decodes it back to text for Mermaid.
  assert.match(html, /&lt;br\/&gt;/);
  assert.doesNotMatch(html, /<br\/>/);
});

test("countDiagrams counts the fences a page draws as diagrams, and no others", () => {
  const body = [
    "```mermaid",
    "flowchart LR",
    "  a --> b",
    "```",
    "",
    "~~~mermaid",
    "sequenceDiagram",
    "~~~",
    "",
    "- In a list:",
    "",
    "  ```mermaid",
    "  pie",
    "  ```",
    "",
    "> ```mermaid",
    "> graph TD",
    "> ```",
    "",
    "````md",
    "```mermaid",
    "quoted, so shown as code",
    "```",
    "````",
    "",
    "    ```mermaid",
    "    an indented code block",
    "    ```",
    "",
    "```ts",
    "const x = 1;",
    "```",
  ].join("\n");
  assert.equal(countDiagrams(body), 4);
  // Each one counted is one the page draws.
  assert.equal(render(body).match(/class="mermaid"/g)?.length, 4);
  assert.equal(countDiagrams(body.replace(/\n/g, "\r\n")), 4);
  assert.equal(countDiagrams("No diagrams here.\n"), 0);
});

test("non-mermaid code fences are still syntax-highlighted", () => {
  const html = render("```ts\nconst x: number = 1;\n```\n");
  assert.match(html, /class="language-ts"/);
  assert.match(html, /hljs/); // highlight.js markup present
  assert.doesNotMatch(html, /class="mermaid"/);
});

/** The TeX KaTeX was handed, which it keeps in the MathML it emits. */
const texOf = (html: string) =>
  [...html.matchAll(/<annotation encoding="application\/x-tex">([^<]*)<\/annotation>/g)].map(
    (match) => match[1]
  );

test("$…$ is typeset by KaTeX with its backslashes intact", () => {
  // Issue #7: as plain text, markdown-it read `\,` as an escaped comma and
  // dropped the backslash, so the unit came out as `\mathrm{L,min^{-1}}`.
  const html = render(String.raw`Flow at $Q_L=120\ \mathrm{L\,min^{-1}}$ into the tank.`);
  assert.match(html, /<span class="katex">/);
  assert.deepEqual(texOf(html), [String.raw`Q_L=120\ \mathrm{L\,min^{-1}}`]);
  assert.doesNotMatch(html, /\$/);
});

test("emphasis and escape characters inside a formula reach KaTeX untouched", () => {
  const html = render(String.raw`Then $x*y*z$ and $\{a_i\}$ and $b_i$.`);
  assert.doesNotMatch(html, /<em>/);
  assert.deepEqual(texOf(html), ["x*y*z", String.raw`\{a_i\}`, "b_i"]);
});

test("dollar amounts in prose are not read as math", () => {
  const html = render("It costs $5 and $10, or $5-$10. A lone $ x$ too.");
  assert.doesNotMatch(html, /katex/);
  assert.match(html, /It costs \$5 and \$10, or \$5-\$10\. A lone \$ x\$ too\./);
});

test("TeX spaced inside its dollars is typeset", () => {
  // Issue #19: an agent wrote these on their own lines, and Pandoc's rule left
  // them as text while the $$ formulas around them were typeset.
  const html = render(
    String.raw`$ \boxed{Ha_b\approx 2.07\times10^3}. $` +
      "\n\n" +
      String.raw`$ k_{L,b}=1.533\times10^{-4}\ \mathrm{m/s}, $` +
      "\n\nThen $x^2 $ and $ \\ce{2OH- + CO2}$ and $ \\Delta H = 40.7 kJ mol^{-1} $."
  );
  assert.deepEqual(texOf(html), [
    String.raw`\boxed{Ha_b\approx 2.07\times10^3}.`,
    String.raw`k_{L,b}=1.533\times10^{-4}\ \mathrm{m/s},`,
    "x^2",
    String.raw`\ce{2OH- + CO2}`,
    String.raw`\Delta H = 40.7 kJ mol^{-1}`,
  ]);
  assert.doesNotMatch(html, /\$/);
});

test("a spaced $ … $ standing as its own paragraph is display math", () => {
  const body = "Using the result,\n\n$ k_L = \\frac{D}{\\delta} $\n\ngives\n";
  const html = render(body);
  const [, math] = sourceBlocks(body);
  assert.equal(math.line, 2);
  assert.match(
    html,
    new RegExp(`<div class="math-block" data-src-line="2" data-src-hash="${math.hash}"><span class="katex-display">`)
  );
  assert.deepEqual(texOf(html), [String.raw`k_L = \frac{D}{\delta}`]);
});

test("a tight $…$ on its own line, or a spaced one in a sentence or list, stays inline", () => {
  for (const body of [
    "$k_L = \\frac{D}{\\delta}$\n",
    "Then $ k_L = \\frac{D}{\\delta} $ holds.\n",
    "- $ k_L = \\frac{D}{\\delta} $\n- $ x^2 $\n",
    "1. $ k_L = \\frac{D}{\\delta} $\n\n2. $ x^2 $\n",
  ]) {
    const html = render(body);
    assert.match(html, /<span class="katex">/, body);
    assert.doesNotMatch(html, /math-block|katex-display/, body);
  }
});

test("a spaced $ … $ alone in a blockquote is display math", () => {
  assert.match(render("> $ x^2 $\n"), /<blockquote[^>]*>\n<div class="math-block"><span class="katex-display">/);
});

test("a $ … $ formula over several lines is not torn into headings or lists", () => {
  // Issue #20: each lone `=` was read as a setext underline, so the formula
  // came out as two <h1>s and a paragraph of raw TeX.
  const body =
    "For a slice of area $A_c$,\n\n" +
    "$ \\frac{d\\dot n_{A,G}}{dz}\n=\n-A_c r_A\n=\n-A_c a_e j_A. $\n\n" +
    "gives\n\n" +
    "$ \\boxed{ \\frac{dY}{dz}\n=\n-\\frac{A_c r_A}{\\dot n_I} }. $\n\n" +
    "$ k_1 c_A\n- k_2 c_B $\n";
  const html = render(body);
  assert.doesNotMatch(html, /<h1|<ul|\$/);
  assert.deepEqual(extractSections(body), []);
  assert.deepEqual(texOf(html), [
    "A_c",
    "\\frac{d\\dot n_{A,G}}{dz}\n=\n-A_c r_A\n=\n-A_c a_e j_A.",
    "\\boxed{ \\frac{dY}{dz}\n=\n-\\frac{A_c r_A}{\\dot n_I} }.",
    "k_1 c_A\n- k_2 c_B",
  ]);
  const blocks = sourceBlocks(body);
  assert.deepEqual(
    blocks.map((block) => block.line),
    [0, 2, 8, 10, 14]
  );
  assert.match(
    html,
    new RegExp(`<div class="math-block" data-src-line="2" data-src-hash="${blocks[1].hash}"><span class="katex-display">`)
  );
  assert.equal(html.match(/katex-display/g)?.length, 3);
});

test("past a several-line formula, its paragraph runs on as any other", () => {
  const html = render("$ \\frac{a}{b}\n=\nc $ where $c$ is\nthe rate.\n\n- next\n");
  assert.match(html, /^<p[^>]*><span class="katex">/);
  assert.match(html, / where <span class="katex">.* is\nthe rate\.<\/p>\n<ul /s);
  assert.doesNotMatch(html, /<h1|katex-display/);

  // A tight one wrapped in prose renders as it always has.
  assert.match(render("$a +\nb$ is the sum.\n"), /^<p[^>]*><span class="katex">.*<\/span> is the sum\.<\/p>\n$/s);
});

test("a paragraph led by a price keeps its Markdown, and a blank line ends a formula", () => {
  const prices = render("$ 5 for the first\n- and 3 $ for the rest\n");
  assert.doesNotMatch(prices, /katex/);
  assert.match(prices, /<ul /);
  const blank = render("$ x^2\n=\n\ny $\n");
  assert.doesNotMatch(blank, /katex/);
  assert.match(blank, /<h1/);
});

test("prices spaced from their dollars stay prose", () => {
  const prose = [
    "3 $ bananas and 5 $ apples",
    "3 $ + 5 $ = 8 $",
    "It costs 3 $ per m^2 and 5 $ per m^3.",
    "Set 3 $ as MAX_PRICE, 5 $ as the floor.",
    String.raw`Pay 3 $ for the \LaTeX course and 5 $ for books.`,
    "Stojí 3 $ za kilo a 5 $ za m^2 balení.",
  ];
  for (const line of prose) {
    const html = render(line);
    assert.doesNotMatch(html, /katex/, line);
    assert.ok(html.includes(line), line);
  }
});

test("an escaped dollar is a literal dollar", () => {
  const html = render(String.raw`Pay \$x$ now`);
  assert.doesNotMatch(html, /katex/);
  assert.match(html, /Pay \$x\$ now/);
});

test("a $$ block is display math, anchored like any other block", () => {
  const html = render("Intro.\n\n$$\nQ = a\n- b\n$$\n\nAfter.\n");
  // `- b` would start a list if the lines were left to the paragraph rule.
  assert.doesNotMatch(html, /<ul/);
  assert.match(html, /<div class="math-block" data-src-line="2" data-src-hash="[0-9a-f]{8}"><span class="katex-display">/);
  assert.deepEqual(texOf(html), ["Q = a\n- b"]);
  assert.match(html, /<p[^>]*>After\.<\/p>/);
});

test("sourceBlocks agrees with the renderer on a math block's anchor", () => {
  const body = "Intro.\n\n$$\nE = mc^2\n$$\n";
  const [, math] = sourceBlocks(body);
  assert.equal(math.line, 2);
  assert.match(render(body), new RegExp(`class="math-block" data-src-line="2" data-src-hash="${math.hash}"`));
});

test("a one-line $$ … $$ is a display block too", () => {
  const html = render("$$ E = mc^2 $$\n");
  assert.match(html, /<div class="math-block"[^>]*><span class="katex-display">/);
  assert.deepEqual(texOf(html), ["E = mc^2"]);
});

test("$$ … $$ inside a paragraph is displayed where it stands", () => {
  const html = render("Liquid enters at\n$$ Q_L = 2 $$ per second.");
  assert.match(html, /<p[^>]*>Liquid enters at\n<span class="katex-display">/);
  assert.match(html, /per second\.<\/p>/);
});

test("an unclosed $$ costs one paragraph, not the rest of the page", () => {
  const html = render("$$\nx\n\nNext paragraph.\n\n$$\ny\n$$\n");
  assert.match(html, /<p[^>]*>\$\$\nx<\/p>/);
  assert.match(html, /<p[^>]*>Next paragraph\.<\/p>/);
  assert.deepEqual(texOf(html), ["y"]);
});

test("TeX that KaTeX cannot parse shows as an error, not a broken page", () => {
  const html = render(String.raw`Bad $\frac{1}{$ here.`);
  assert.match(html, /class="katex-error"/);
  assert.match(html, /here\.<\/p>/);
});

test("math cannot make links: KaTeX's \\href stays untrusted", () => {
  const html = render(String.raw`$\href{javascript:alert(1)}{x}$`);
  assert.doesNotMatch(html, /<a /);
});

test("\\ce from mhchem typesets chemical formulas", () => {
  const html = render(String.raw`Absorbing $\ce{CO2 + 2OH- -> CO3^2- + H2O}$.`);
  assert.match(html, /<span class="katex">/);
  assert.doesNotMatch(html, /katex-error|#cc0000/);
});

test("a heading's formula appears in the rail as its TeX", () => {
  const [section] = extractSections("## Rate of $r_A$\n");
  assert.equal(section.text, "Rate of r_A");
});

test("\\(…\\) and \\[…\\] are typeset by KaTeX with their backslashes intact", () => {
  // Issue #8: the escape rule read `\[` as a literal bracket and `\,` and `\!`
  // as escaped punctuation, so the page showed `[ 2,\mathrm{NH_3}… ]`.
  const html = render(
    String.raw`Equilibrium \[ 2\,\mathrm{NH_3}\rightleftharpoons \mathrm{N_2} \]` +
      String.raw` with no products other than \(\mathrm{N_2}\) and \(k_0\exp\!\left(-\frac{E_a}{RT}\right)\).`
  );
  assert.deepEqual(texOf(html), [
    String.raw`2\,\mathrm{NH_3}\rightleftharpoons \mathrm{N_2}`,
    String.raw`\mathrm{N_2}`,
    String.raw`k_0\exp\!\left(-\frac{E_a}{RT}\right)`,
  ]);
  assert.match(html, /Equilibrium <span class="katex-display">/);
  assert.equal(html.match(/<span class="katex-display">/g)?.length, 1);
  assert.doesNotMatch(html, /\\\[|\\\(/);
});

test("a \\[ … \\] block is display math, anchored like any other block", () => {
  const html = render("Intro.\n\n\\[\nQ = a \\\\\n- b\n\\]\n\nAfter.\n");
  assert.doesNotMatch(html, /<ul/);
  assert.match(html, /<div class="math-block" data-src-line="2" data-src-hash="[0-9a-f]{8}"><span class="katex-display">/);
  assert.deepEqual(texOf(html), ["Q = a \\\\\n- b"]);
  assert.match(html, /<p[^>]*>After\.<\/p>/);
});

test("a one-line \\[ … \\] is a display block too", () => {
  const html = render("\\[ E = mc^2 \\]\n");
  assert.match(html, /<div class="math-block"[^>]*><span class="katex-display">/);
  assert.deepEqual(texOf(html), ["E = mc^2"]);
});

test("escaped brackets around prose stay brackets", () => {
  const html = render(String.raw`See \[1\] and \[sic\], tick \[x\].` + "\n\n" + String.raw`\[Editor's note\]`);
  assert.doesNotMatch(html, /katex/);
  assert.match(html, /See \[1\] and \[sic\], tick \[x\]\./);
  assert.match(html, /<p[^>]*>\[Editor’s note\]<\/p>/);
});

test("an unclosed \\( or \\[ is still an escape", () => {
  const html = render(String.raw`Opens \(a and \[b_1 but never closes.`);
  assert.doesNotMatch(html, /katex/);
  assert.match(html, /Opens \(a and \[b_1 but never closes\./);
});

test("a \\\\ inside \\(…\\) is TeX's, not the closer", () => {
  const html = render(String.raw`Matrix \(\begin{matrix} a \\ b \end{matrix}\) here.`);
  assert.deepEqual(texOf(html), [String.raw`\begin{matrix} a \\ b \end{matrix}`]);
  assert.match(html, /here\.<\/p>/);
});

test("feedback #76: \\\\(…\\\\) and \\\\[…\\\\] are typeset as the formula a MathJax site would see", () => {
  // The MathJax convention doubles every backslash Markdown would eat. Read as
  // Markdown text, `\\circ` is `\circ` and `\\,` is `\,`, while `\_` is `_`.
  const html = render(
    String.raw`Convert \\(780^\\circ\\mathrm C=1053.15\\ \\mathrm K\\) and \\(k\_{L}\\,\mathrm{s}\\).`
  );
  assert.deepEqual(texOf(html), [String.raw`780^\circ\mathrm C=1053.15\ \mathrm K`, String.raw`k_{L}\,\mathrm{s}`]);
  assert.doesNotMatch(html, /katex-display/);
  assert.doesNotMatch(html, /\\\(|\\\)/);

  const display = render(String.raw`Then \\[ \\frac{a}{b} \\] inline.` + "\n");
  assert.deepEqual(texOf(display), [String.raw`\frac{a}{b}`]);
  assert.match(display, /Then <span class="katex-display">/);
});

test("a \\\\[ … \\\\] block is display math, anchored like any other block", () => {
  const html = render("Intro.\n\n\\\\[\nQ = \\\\frac{a}{b} \\\\\\\\\n- b\n\\\\]\n\nAfter.\n");
  assert.doesNotMatch(html, /<ul/);
  assert.match(html, /<div class="math-block" data-src-line="2" data-src-hash="[0-9a-f]{8}"><span class="katex-display">/);
  assert.deepEqual(texOf(html), ["Q = \\frac{a}{b} \\\\\n- b"]);
  assert.match(html, /<p[^>]*>After\.<\/p>/);
});

test("a doubled \\\\(…\\\\) around prose stays the text it shows", () => {
  // Escaping a backslash is how Markdown shows a literal `\(`, so the doubled
  // form needs TeX inside it to be taken.
  const html = render(String.raw`Write \\(n\\) or \\[sic\\] to delimit, as in \\(x\\).`);
  assert.doesNotMatch(html, /katex/);
  assert.match(html, /Write \\\(n\\\) or \\\[sic\\\] to delimit, as in \\\(x\\\)\./);
});

test("a heading's \\(…\\) formula appears in the rail as its TeX", () => {
  const [section] = extractSections(String.raw`### Arrhenius factor \(k(T)=k_0e^{-E_a/RT}\)` + "\n");
  assert.equal(section.text, "Arrhenius factor k(T)=k_0e^{-E_a/RT}");
});

test("[[id:<id>]] resolves to the target's current slug and title", () => {
  const md = createRenderer(
    (slug) => (slug === "kb25/moved-here" ? "Moved Page" : undefined),
    "kb25/page",
    (id) => (id === "abc123" ? "kb25/moved-here" : undefined)
  );
  const html = md.render("See [[id:abc123]].");
  assert.match(html, /href="\/kb25\/moved-here"/);
  assert.match(html, /class="wikilink"/);
  assert.match(html, />Moved Page</);
});

test("[[id:<id>|Label]] keeps the explicit label", () => {
  const md = createRenderer(
    () => "Real Title",
    "kb25/page",
    (id) => (id === "abc123" ? "kb25/target" : undefined)
  );
  const html = md.render("[[id:abc123|Custom Label]]");
  assert.match(html, /href="\/kb25\/target"/);
  assert.match(html, />Custom Label</);
});

test("[[id:<id>]] with an unknown id renders a non-crashing broken link", () => {
  const md = createRenderer(() => undefined, "kb25/page", () => undefined);
  const html = md.render("[[id:ghost|Gone]]");
  assert.match(html, /class="wikilink broken"/);
  assert.match(html, />Gone</);
});

test("a link into the archive is marked, and the pages it leads to are listed", () => {
  const titles = new Map([
    ["kb25/old-design", "Old design"],
    ["kb25/current", "Current"],
  ]);
  const md = createRenderer(
    (slug) => titles.get(slug),
    "kb25/page",
    (id) => (id === "abc123" ? "kb25/old-design" : undefined),
    (slug) => slug === "kb25/old-design"
  );
  const env: Record<string, unknown> = {};
  const html = md.render(
    "See [[id:abc123]], [[kb25/current]], [the old one](/kb25/old-design#why) and [[id:abc123|again]].",
    env
  );
  assert.match(html, /<a href="\/kb25\/old-design" class="wikilink archived-link">Old design<\/a><span class="archived-mark"><\/span>/);
  assert.match(html, /<a href="\/kb25\/old-design#why" class="archived-link">the old one<\/a><span class="archived-mark"><\/span>/);
  assert.match(html, /<a href="\/kb25\/current" class="wikilink">Current<\/a>,/);
  assert.equal(html.match(/archived-mark/g)?.length, 3);
  // Each page once, for the MCP server to tell an agent.
  assert.deepEqual(env.kb25ArchivedLinks, ["kb25/old-design"]);

  // Without the check, as everywhere but a page and the chat, nothing is marked.
  const plain = createRenderer((slug) => titles.get(slug), "kb25/page").render("[[kb25/old-design]]");
  assert.doesNotMatch(plain, /archived/);
});

test("slug-based [[wiki-links]] still resolve when no id resolver is given", () => {
  const md = createRenderer(
    (slug) => (slug === "kb25/other" ? "Other" : undefined),
    "kb25/page"
  );
  const html = md.render("[[kb25/other]]");
  assert.match(html, /href="\/kb25\/other"/);
  assert.match(html, />Other</);
});

/** A renderer with one id-addressable page, for the table tests below. */
const tableRenderer = () =>
  createRenderer(
    (slug) => (slug === "kb25/ledger" ? "Ledger" : undefined),
    "kb25/page",
    (id) => (id === "abc123" ? "kb25/ledger" : undefined)
  );

test("a wiki-link's label pipe inside a table cell is not read as a cell boundary", () => {
  const html = tableRenderer().render(
    "| What | Where |\n| --- | --- |\n| `invoice` | a historical [[id:abc123|ledger]] in Postgres |\n"
  );
  // The whole cell survives: before the fix it ended at "[[id:abc123", and the
  // remainder landed in a third column the header does not have, so it was
  // dropped outright.
  assert.match(html, /<td>a historical <a href="\/kb25\/ledger" class="wikilink">ledger<\/a> in Postgres<\/td>/);
  assert.doesNotMatch(html, /\[\[/);
});

test("a hand-escaped `\\|` in a table cell renders the same, without a stray backslash", () => {
  const html = tableRenderer().render(
    "| A | B |\n| --- | --- |\n| x | see [[id:abc123\\|the ledger]] |\n"
  );
  assert.match(html, /<td>see <a href="\/kb25\/ledger" class="wikilink">the ledger<\/a><\/td>/);
  assert.doesNotMatch(html, /\\/);
});

test("slug wiki-links and table headers get the same treatment as id links", () => {
  const html = tableRenderer().render(
    "| Page [[kb25/ledger|H]] | B |\n| --- | --- |\n| [[kb25/ledger|the ledger]] | y |\n"
  );
  assert.match(html, /<th>Page <a href="\/kb25\/ledger" class="wikilink">H<\/a><\/th>/);
  assert.match(html, /<td><a href="\/kb25\/ledger" class="wikilink">the ledger<\/a><\/td>/);
});

test("a pipe outside a wiki-link still splits cells, and one in prose is untouched", () => {
  const html = tableRenderer().render(
    "| A | B |\n| --- | --- |\n| x | y |\n\nProse with a | pipe and [[id:abc123|a link]].\n"
  );
  assert.match(html, /<td>x<\/td>\n<td>y<\/td>/);
  assert.match(html, /<p[^>]*>Prose with a \| pipe and <a href="\/kb25\/ledger" class="wikilink">a link<\/a>\.<\/p>/);
});

test("a table-shaped code sample keeps its wiki-link pipe verbatim", () => {
  const html = tableRenderer().render(
    "```\n| A | B |\n| --- | --- |\n| x | [[id:abc123|ledger]] |\n```\n"
  );
  assert.match(html, /\[\[id:abc123\|ledger\]\]/);
  assert.doesNotMatch(html, /\\\|/);
});

test("escaping table pipes leaves a block's source anchor pointing at the stored body", () => {
  const body = "| A | B |\n| --- | --- |\n| x | [[id:abc123|ledger]] |\n";
  const html = tableRenderer().render(body);
  const hash = /data-src-hash="([0-9a-f]+)"/.exec(html)?.[1];
  // The note write path re-derives this from the file on disk, which still has
  // the unescaped pipe — the two must agree or notes on the table cannot save.
  assert.equal(hash, sourceBlocks(body)[0].hash);
});

test("a table scrolls inside its own box, and the note anchor sits around that", () => {
  const body = "Intro.\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n";
  const html = render(body);
  const table = sourceBlocks(body)[1];
  // The anchor goes on .table-wrap, outside .table-scroll, so a note's pin
  // hanging in the gutter is not clipped by the scroller.
  assert.match(
    html,
    new RegExp(`<div class="table-wrap" data-src-line="2" data-src-hash="${table.hash}"><div class="table-scroll">\\n<table>\\n`)
  );
  assert.match(html, /<\/table>\n<\/div><\/div>\n/);
  assert.doesNotMatch(html, /<table [^>]/);
});

test("images render without size attributes by default", () => {
  const html = render("![Diagram](_assets/pic.png)");
  assert.match(html, /<img src="\/kb25\/_assets\/pic\.png" alt="Diagram">/);
});

test("`=WxH` sets width only when height is omitted", () => {
  const html = render("![Diagram](_assets/pic.png =600x)");
  assert.match(html, /src="\/kb25\/_assets\/pic\.png"/); // asset rewrite still applies
  assert.match(html, /width="600"/);
  assert.doesNotMatch(html, /height=/);
  assert.doesNotMatch(html, /=600x/); // spec consumed, not left in the URL
});

test("`=WxH` sets both dimensions, and height alone works", () => {
  assert.match(render("![D](_assets/pic.png =600x400)"), /width="600" height="400"/);
  const heightOnly = render("![D](_assets/pic.png =x400)");
  assert.match(heightOnly, /height="400"/);
  assert.doesNotMatch(heightOnly, /width=/);
});

test("a size spec coexists with a title", () => {
  const html = render('![D](_assets/pic.png "A title" =600x)');
  assert.match(html, /title="A title"/);
  assert.match(html, /width="600"/);
});

test("a size spec with no dimensions is not an image", () => {
  const html = render("![D](_assets/pic.png =x)");
  assert.doesNotMatch(html, /<img/);
});

test("an image from another site, sized or not, is a link to it and never loads", () => {
  const html = render("![D](https://example.com/pic.png =320x)");
  assert.doesNotMatch(html, /<img|width=/);
  assert.match(html, /<a class="outside-image" href="https:\/\/example\.com\/pic\.png">D<\/a>/);
});

test("an image of an HTML asset is a widget: a sandboxed frame from /_embed, in a figure", () => {
  const html = render("![TCP *handshake*, step by step](_assets/tcp-handshake.html =x420)");
  assert.match(
    html,
    /^<figure class="widget" data-src-line="0" data-src-hash="[0-9a-f]+"><iframe class="widget-frame" src="\/_embed\/kb25\/_assets\/tcp-handshake\.html" title="TCP handshake, step by step" sandbox="allow-scripts" loading="lazy" height="420"><\/iframe><figcaption>TCP handshake, step by step<\/figcaption><\/figure>\n$/
  );
  assert.doesNotMatch(html, /<img|<p|allow-same-origin/);
});

test("a widget's frame takes =WxH like an image, and no alt text means no caption", () => {
  const html = render("![](_assets/figures/Wave.HTML =600x300)");
  assert.match(html, /<figure class="widget"[^>]*><iframe [^>]*src="\/_embed\/kb25\/_assets\/figures\/Wave\.HTML"/);
  assert.match(html, /title="figures\/Wave\.HTML"/);
  assert.match(html, /width="600" height="300"/);
  assert.doesNotMatch(html, /figcaption/);
});

test("a widget among words, or in a tight list, is a frame without a figure", () => {
  const inline = render("Before ![Model](_assets/model.html) after.");
  assert.match(inline, /^<p [^>]*>Before <iframe class="widget-frame" [^>]*title="Model"[^>]*><\/iframe> after\.<\/p>/);
  assert.doesNotMatch(inline, /figure/);
  const listed = render("- ![Model](_assets/model.html)\n- next");
  assert.match(listed, /<li><iframe class="widget-frame" [^>]*><\/iframe><\/li>/);
  assert.doesNotMatch(listed, /figure/);
});

test("only an HTML file in the page's own _assets is a widget", () => {
  // In a space's _assets, so an image, but not a widget of this page.
  for (const src of ["_assets/plot.svg", "_assets/notes.htm", "/other/_assets/w.html"]) {
    const html = render(`![W](${src})`);
    assert.match(html, /<img /, src);
    assert.doesNotMatch(html, /iframe|figure/, src);
  }
  // Not in any _assets: neither a widget nor an image.
  for (const src of ["https://example.com/w.html", "w.html"]) {
    const html = render(`![W](${src})`);
    assert.match(html, /<a class="outside-image"/, src);
    assert.doesNotMatch(html, /iframe|figure|<img/, src);
  }
});

test("a page outside any space has no widgets: there is no _assets to show them from", () => {
  const html = createRenderer(() => undefined, "").render("![W](_assets/w.html)");
  assert.match(html, /<img src="_assets\/w\.html" alt="W">/);
});

test("a widget's alt text and name are escaped into the frame", () => {
  const html = render('![a "quoted" <b>](_assets/x%22y.html)');
  assert.match(html, /title="a &quot;quoted&quot; &lt;b&gt;"/);
  assert.match(html, /<figcaption>a &quot;quoted&quot; &lt;b&gt;<\/figcaption>/);
  assert.match(html, /src="\/_embed\/kb25\/_assets\/x%22y\.html"/);
});

/** A `kb25:note` comment as it appears on disk, with the given text. */
const noteComment = (id: string, text: string, quote?: string) =>
  ["<!-- kb25:note id=" + id + " kind=task", ...(quote ? ["> " + quote, ""] : []), text, "-->"].join(
    "\n"
  );

test("a kb25:note comment renders nothing, not escaped text", () => {
  const html = render(noteComment("aaa", "Fix this.", "the phrase") + "\nAnnotated paragraph.\n");
  assert.doesNotMatch(html, /kb25:note/);
  assert.doesNotMatch(html, /&lt;!--/);
  assert.doesNotMatch(html, /Fix this\./);
  assert.match(html, /Annotated paragraph\./);
});

test("the block below a note carries its id, and every top-level block is anchored", () => {
  const html = render("# Title\n\n" + noteComment("aaa", "Fix this.") + "\nAnnotated paragraph.\n");
  // The heading also carries its section id and copy affordance; what matters
  // here is that the source anchors survive alongside them.
  assert.match(html, /<h1 data-src-line="0" data-src-hash="[0-9a-f]{8}" id="title">Title</);
  assert.match(html, /<p data-src-line="\d+" data-src-hash="[0-9a-f]{8}" data-kb25-notes="aaa">/);
});

test("a note leaves every block's fingerprint as it was, and moves only the lines below it", () => {
  // NOTES_SCRIPT relies on this to take a page's notes from a fresh render in
  // place: the blocks of the two renders line up by fingerprint (feedback #50).
  const before = "# Title\n\nFirst paragraph.\n\nSecond paragraph.\n\nThird paragraph.\n";
  const after = before.replace("Second", noteComment("aaa", "Fix this.", "Second") + "\nSecond");
  const anchors = (body: string) =>
    [...render(body).matchAll(/data-src-line="(\d+)" data-src-hash="([0-9a-f]+)"/g)].map((m) => ({
      line: Number(m[1]),
      hash: m[2],
    }));
  const was = anchors(before);
  const now = anchors(after);
  assert.equal(now.length, 4);
  assert.deepEqual(
    now.map((a) => a.hash),
    was.map((a) => a.hash)
  );
  assert.deepEqual(
    now.slice(0, 2).map((a) => a.line),
    was.slice(0, 2).map((a) => a.line)
  );
  assert.ok(now[3].line > was[3].line);
});

test("two notes stacked on one block are both listed on it", () => {
  const html = render(
    noteComment("aaa", "First.") + "\n" + noteComment("bbb", "Second.") + "\nParagraph.\n"
  );
  assert.match(html, /data-kb25-notes="aaa bbb"/);
});

test("a note whose text contains --- is not parsed as a setext heading", () => {
  // `lheading` looks for an underline before consulting terminator rules, so
  // this only works because the note rule is registered first in the chain.
  const html = render(noteComment("aaa", "Before\n---\nAfter") + "\nParagraph.\n");
  assert.doesNotMatch(html, /<h2/);
  assert.doesNotMatch(html, /kb25:note/);
  assert.match(html, /<p data-src-line="\d+"[^>]*data-kb25-notes="aaa">Paragraph\.<\/p>/);
});

test("an unterminated note comment renders as text instead of eating the page", () => {
  const html = render("<!-- kb25:note id=aaa kind=task\nnever closed\n\nReal content.\n");
  assert.match(html, /&lt;!-- kb25:note/);
  assert.match(html, /Real content\./);
});

test("an ordinary HTML comment still renders escaped, unchanged", () => {
  const html = render("<!-- just a comment -->\n\nParagraph.\n");
  assert.match(html, /&lt;!-- just a comment --&gt;/);
});

test("a note written inside a list annotates the whole list", () => {
  const html = render("- one\n- two\n\n  " + noteComment("aaa", "Fix.").replace(/\n/g, "\n  ") + "\n");
  assert.doesNotMatch(html, /kb25:note/);
  assert.match(html, /<ul data-src-line="0"[^>]*data-kb25-notes="aaa">/);
});

test("a note between the items of a tight list does not merge them", () => {
  const html = render("- one\n\n  " + noteComment("aaa", "Fix.").replace(/\n/g, "\n  ") + "\n\n  two\n");
  assert.doesNotMatch(html, /onetwo/);
});

test("code fences carry the anchor on the <pre>, not the inner <code>", () => {
  const html = render(noteComment("aaa", "Wrong flag.") + "\n```sh\nls -a\n```\n");
  assert.match(html, /<pre data-src-line="\d+" data-src-hash="[0-9a-f]{8}" data-kb25-notes="aaa">/);
  assert.match(html, /<code class="language-sh">/);
});

test("mermaid containers keep their class alongside the anchor", () => {
  const html = render("```mermaid\nflowchart LR\n  a --> b\n```\n");
  assert.match(html, /<pre data-src-line="0" data-src-hash="[0-9a-f]{8}" class="mermaid">/);
});

test("sourceBlocks reports the same anchors the renderer stamps into the HTML", () => {
  const body = "# Title\n\nFirst paragraph.\n\n- a\n- b\n\n```sh\nls\n```\n";
  const html = render(body);
  for (const block of sourceBlocks(body)) {
    assert.match(
      html,
      new RegExp(`data-src-line="${block.line}" data-src-hash="${block.hash}"`),
      `no rendered block at line ${block.line} with hash ${block.hash}`
    );
  }
  assert.deepEqual(
    sourceBlocks(body).map((b) => b.line),
    [0, 2, 4, 7]
  );
});

test("adding a note shifts a block's line but leaves its hash alone", () => {
  const body = "First paragraph.\n\nSecond paragraph.\n";
  const annotated = "First paragraph.\n\n" + noteComment("aaa", "Fix.") + "\nSecond paragraph.\n";
  const before = sourceBlocks(body);
  const after = sourceBlocks(annotated);
  assert.notEqual(before[1].line, after[1].line); // the block moved down
  assert.equal(before[1].hash, after[1].hash); // ...but is still the same block
});

test("a note nested in a list does not change the list's hash", () => {
  const plain = "- one\n- two\n";
  const annotated = "- one\n- two\n\n  " + noteComment("aaa", "Fix.").replace(/\n/g, "\n  ") + "\n";
  assert.equal(sourceBlocks(plain)[0].hash, sourceBlocks(annotated)[0].hash);
});

// --- section anchors ---------------------------------------------------------

test("headingSlug lowercases, separates on punctuation, and trims", () => {
  assert.equal(
    headingSlug("Choose between per-directory CLAUDE.md and path-scoped rules"),
    "choose-between-per-directory-claude-md-and-path-scoped-rules"
  );
  assert.equal(headingSlug("Step 1: Install"), "step-1-install");
  assert.equal(headingSlug("Traces (beta)"), "traces-beta");
  assert.equal(headingSlug("Postgres or DBX?"), "postgres-or-dbx");
});

test("headingSlug drops quotes rather than breaking the word on them", () => {
  // `typographer` has already curled the apostrophe by the time the rule runs,
  // so both shapes have to land on the same anchor.
  assert.equal(headingSlug("Session isn't responding"), "session-isnt-responding");
  assert.equal(headingSlug("Session isn’t responding"), "session-isnt-responding");
});

test("headingSlug folds diacritics but keeps letters that do not decompose", () => {
  // Folding keeps a Czech anchor typable once a browser percent-encodes it;
  // an ASCII-only rule would leave the Chinese headings with no anchor at all.
  assert.equal(headingSlug("Příliš žluťoučký kůň"), "prilis-zlutoucky-kun");
  assert.equal(headingSlug("FDT-94 — DEV landing · Vladimír Kosťukovič"), "fdt-94-dev-landing-vladimir-kostukovic");
  assert.equal(headingSlug("一句话"), "一句话");
  assert.equal(headingSlug("✅ Cluster 1 — verified (2026-08-06)"), "cluster-1-verified-2026-08-06");
});

test("headingSlug collapses separator runs instead of stacking hyphens", () => {
  // A literal hyphen is a separator too; keeping it would make the spaces on
  // either side each add one of their own.
  assert.equal(headingSlug("P1 - Multi-PDF batch"), "p1-multi-pdf-batch");
  assert.equal(headingSlug("A -- B"), "a-b");
  // Underscores survive, so an identifier stays one readable word.
  assert.equal(headingSlug("`user_identifier` — the answer"), "user_identifier-the-answer");
});

test("every heading level gets an id", () => {
  const html = render("# One\n\n## Two\n\n### Three\n\n#### Four\n\n##### Five\n\n###### Six\n");
  for (const [tag, id] of [["h1", "one"], ["h2", "two"], ["h3", "three"], ["h4", "four"], ["h5", "five"], ["h6", "six"]]) {
    assert.match(html, new RegExp(`<${tag}[^>]* id="${id}"`));
  }
});

test("repeated heading text is suffixed, and the first keeps the bare anchor", () => {
  const html = render("## Problem\n\ntext\n\n## Problem\n\ntext\n\n## Problem\n");
  assert.match(html, /<h2[^>]* id="problem">/);
  assert.match(html, /<h2[^>]* id="problem-2">/);
  assert.match(html, /<h2[^>]* id="problem-3">/);
});

test("a heading whose text already looks like a suffix does not collide", () => {
  // Counting base names alone would hand out `problem-2` twice here.
  const html = render("## Problem\n\n## Problem\n\n## problem-2\n");
  const ids = [...html.matchAll(/<h2[^>]* id="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ["problem", "problem-2", "problem-2-2"]);
  assert.equal(new Set(ids).size, ids.length);
});

test("a {#pin} sets the anchor and is not rendered as heading text", () => {
  const html = render("## Rate limits {#limits}\n");
  assert.match(html, /<h2[^>]* id="limits">/);
  assert.match(html, />Rate limits</);
  assert.doesNotMatch(html, /\{#limits\}/);
});

test("a {#pin} survives markup at the end of the heading", () => {
  assert.match(render("## Rate `limits` {#a}\n"), /<h2[^>]* id="a">Rate <code>limits<\/code></);
  assert.match(render("## Trailing *stress* {#b}\n"), /<h2[^>]* id="b">Trailing <em>stress<\/em></);
});

test("a brace group that is not at the end is left alone", () => {
  const html = render("## Has {#notapin} in the middle\n");
  assert.match(html, /<h2[^>]* id="has-notapin-in-the-middle">/);
  assert.match(html, /\{#notapin\}/);
});

test("a heading with nothing sluggable falls back to a numbered section id", () => {
  const html = render("## \u{1F389}\n\n## \u{1F680}\n");
  assert.match(html, /<h2[^>]* id="section">/);
  assert.match(html, /<h2[^>]* id="section-2">/);
});

test("each heading carries a copy affordance addressed to the current page", () => {
  const html = render("## Rate limits\n");
  assert.match(
    html,
    /<a class="section-link" href="#rate-limits" data-copy-slug="kb25\/page#rate-limits" data-copy-label="Section link"/
  );
});

test("a non-ASCII anchor is percent-encoded in href but readable in what is copied", () => {
  const html = render("## 一句话\n");
  assert.match(html, /href="#%E4%B8%80%E5%8F%A5%E8%AF%9D"/);
  assert.match(html, /data-copy-slug="kb25\/page#一句话"/);
});

test("extractSections reports the same anchors the renderer stamps", () => {
  const body = "# Title\n\n## Problem\n\n### Detail\n\n## Problem\n";
  const html = render(body);
  const sections = extractSections(body);
  assert.deepEqual(
    sections.map((s) => s.anchor),
    ["title", "problem", "detail", "problem-2"]
  );
  for (const section of sections) {
    assert.match(html, new RegExp(`id="${section.anchor}"`));
  }
});

test("extractSections reports level, text and line, with the pin stripped", () => {
  const sections = extractSections("# Title\n\ntext\n\n## Rate limits {#limits}\n");
  assert.deepEqual(sections, [
    { level: 1, text: "Title", anchor: "title", line: 0 },
    { level: 2, text: "Rate limits", anchor: "limits", line: 4 },
  ]);
});

test("a # line inside a fence is code, not a section", () => {
  const body = "## Real\n\n```bash\n# not a heading\n```\n";
  assert.deepEqual(
    extractSections(body).map((s) => s.anchor),
    ["real"]
  );
  assert.doesNotMatch(render(body), /id="not-a-heading"/);
});

// --- fragments in links ------------------------------------------------------

test("[[slug#section]] resolves the page and keeps the fragment", () => {
  const md = createRenderer(
    (slug) => (slug === "kb25/ledger" ? "Ledger" : undefined),
    "kb25/page"
  );
  const html = md.render("See [[kb25/ledger#retention]].");
  assert.match(html, /<a href="\/kb25\/ledger#retention" class="wikilink">Ledger<\/a>/);
});

test("[[id:<id>#section]] resolves the id and keeps the fragment", () => {
  const md = createRenderer(
    (slug) => (slug === "kb25/moved-here" ? "Moved Page" : undefined),
    "kb25/page",
    (id) => (id === "abc123" ? "kb25/moved-here" : undefined)
  );
  const html = md.render("See [[id:abc123#retention|the rules]].");
  assert.match(html, /<a href="\/kb25\/moved-here#retention" class="wikilink">the rules<\/a>/);
});

test("an unknown id with a fragment still renders as visibly broken", () => {
  const md = createRenderer(() => undefined, "kb25/page", () => undefined);
  const html = md.render("See [[id:nope#retention]].");
  assert.match(html, /class="wikilink broken"/);
  assert.match(html, /href="\/id:nope#retention"/);
});

test("a fragment on a bare wiki-link does not become part of the page name", () => {
  const md = createRenderer(
    (slug) => (slug === "kb25/ledger" ? "Ledger" : undefined),
    "kb25/page"
  );
  const html = md.render("See [[ledger#retention]].");
  assert.match(html, /href="\/kb25\/ledger#retention"/);
});

test("a non-ASCII fragment is encoded in the href", () => {
  const md = createRenderer(
    (slug) => (slug === "kb25/ledger" ? "Ledger" : undefined),
    "kb25/page"
  );
  assert.match(
    md.render("[[kb25/ledger#一句话]]"),
    /href="\/kb25\/ledger#%E4%B8%80%E5%8F%A5%E8%AF%9D"/
  );
});

test("a pin outranks a derived slug that would have taken its name first", () => {
  // A pin is a promise to whatever already links there. Letting the earlier
  // heading claim `overview` would demote the pin to `overview-2` and break it.
  const html = render("## Overview\n\ntext\n\n## Something else {#overview}\n");
  assert.match(html, /<h2[^>]* id="overview-2">Overview</);
  assert.match(html, /<h2[^>]* id="overview">Something else</);
});

test("a second heading pinned to the same id falls back to its own text", () => {
  const html = render("## First {#dup}\n\n## Second {#dup}\n");
  assert.match(html, /<h2[^>]* id="dup">First</);
  assert.match(html, /<h2[^>]* id="second">Second</);
});

test("a pin containing -- is still removed from the rendered heading", () => {
  // typographer turns the pin's `--` into an en-dash before the strip runs, so
  // a strict pattern slides off it and leaves `{#a-b}` showing.
  const html = render("## Rate limits {#a--b}\n");
  assert.match(html, /<h2[^>]* id="a--b">Rate limits</);
  assert.doesNotMatch(html, /\{#/);
});

test("a heading cannot take an id the page already uses for something else", () => {
  // getElementById returns the first match in document order, and every heading
  // precedes layout()'s own <div id="kb25-notes">.
  assert.match(render("## KB25 notes\n"), /<h2[^>]* id="kb25-notes-2">/);
});

test("a section's text is what the reader sees, not the raw source", () => {
  assert.equal(extractSections("## `api.foo` is *gone*\n")[0].text, "api.foo is gone");
  assert.equal(extractSections("Setext heading\n---\n")[0].text, "Setext heading");
});

test("the copy affordance is an empty element, so no glyph joins the heading text", () => {
  // A "#" text node here would be swept up by a reader dragging across the
  // heading to leave a note on it. CSS draws it instead.
  const html = render("## Rate limits\n");
  assert.match(html, /data-copy-label="Section link" aria-label="Copy link to section: Rate limits"><\/a>/);
});

test("rendering parks the same sections on env that extractSections reports", () => {
  const body = "## One\n\n### Two\n\n## One\n";
  const env: Record<string, unknown> = {};
  createRenderer(() => undefined, "kb25/page").render(body, env);
  assert.deepEqual(env.kb25Sections, extractSections(body));
});

// --- locating a quote --------------------------------------------------------

/** A page with one of every shape a quote can be aimed at. */
const quotable = [
  "Run the **rolling restart** script -- see `deploy.sh` for the flags.", // 0
  "",
  "## Rollback steps", // 2
  "",
  "- drain the node", // 4
  "- then [restart it](https://example.com/restart)",
  "",
  noteComment("aaa11111", "document the drain timeout", "drain the node"), // 7
  "Restart it by hand only when the script refuses.", // 12
  "",
  "```sh", // 14
  "kubectl drain node-1",
  "```",
  "",
  "```mermaid", // 18
  "flowchart LR",
  "  a --> b",
  "```",
].join("\n");

/** The line locateQuote picked, or the reason it refused. */
const locate = (quote: string, body = quotable) => {
  const found = locateQuote(body, quote);
  return found.ok ? found.line : found.reason;
};

test("locateQuote finds a plain phrase and reports its block's line", () => {
  assert.equal(locate("Rollback steps"), 2);
  assert.equal(locate("Restart it by hand"), 12);
  assert.equal(locate("kubectl drain node-1"), 14);
});

test("locateQuote reads through markup, from either side of it", () => {
  // The agent reads raw Markdown and the browser searches rendered text, so both
  // spellings of the same phrase have to land on the same block.
  assert.equal(locate("the rolling restart script"), 0);
  assert.equal(locate("the **rolling restart** script"), 0);
  assert.equal(locate("see `deploy.sh` for the flags"), 0);
  assert.equal(locate("then restart it"), 4); // link text, not the URL
});

test("locateQuote stores the page's text, not the caller's spelling of it", () => {
  // What comes back is what `markQuote` will look for in the rendered page, so
  // the markup is gone and the typographer's punctuation is in.
  const found = locateQuote(quotable, "script -- see `deploy.sh`");
  assert.equal(found.ok && found.quote, "script \u2013 see deploy.sh");
});

test("locateQuote matches an ASCII quotation mark against a smartened one", () => {
  const body = 'He said "yes" to the rollback.\n';
  const found = locateQuote(body, 'said "yes');
  // Matched through the fold, but stored in the form the page actually renders.
  assert.equal(found.ok && found.quote, "said \u201cyes");
});

test("locateQuote refuses a phrase that sits in more than one block", () => {
  const body = "Restart the workers.\n\nSomething else.\n\nRestart the workers.\n";
  const found = locateQuote(body, "Restart the workers");
  assert.equal(found.ok, false);
  assert.equal(found.ok === false && found.reason, "ambiguous");
  assert.equal(found.ok === false && found.reason === "ambiguous" && found.blocks, 2);
});

test("locateQuote takes a phrase repeated inside one block, which is one place", () => {
  // The anchor is that block either way, and the browser marks the first hit —
  // exactly what a person's note on the same words already does.
  const body = "The script calls the script twice.\n";
  assert.equal(locate("the script", body), 0);
});

test("locateQuote refuses a phrase spanning two blocks, and says nothing found", () => {
  assert.equal(locate("then restart it Restart it by hand"), "not-found");
});

test("locateQuote reads across the paragraphs inside one block", () => {
  // Two paragraphs in one list item are still one block, and the browser
  // searches the whole <ul> — so a quote across them is findable.
  const body = "- item one\n\n  second paragraph of it\n";
  assert.equal(locate("item one second paragraph of it", body), 0);
});

test("locateQuote cannot see a note's own text, which is not on the page", () => {
  assert.equal(locate("document the drain timeout"), "not-found");
});

test("locateQuote refuses a quote inside a mermaid fence", () => {
  // Mermaid owns those text nodes and `markQuote` steps around them, so a note
  // anchored there could only ever read as drifted.
  assert.equal(locate("flowchart LR"), "not-found");
});

test("locateQuote refuses a quote with no words in it", () => {
  assert.equal(locate(""), "empty");
  assert.equal(locate("   \n  "), "empty");
  // An image is an attribute by the time it reaches the reader, not text.
  assert.equal(locate("![a diagram](x.png)", "![a diagram](x.png)\n"), "empty");
});

test("locateQuote only ever names a line sourceBlocks also reports", () => {
  const lines = new Set(sourceBlocks(quotable).map((block) => block.line));
  for (const quote of ["Rollback steps", "the rolling restart script", "drain the node"]) {
    const found = locateQuote(quotable, quote);
    assert.equal(found.ok, true);
    assert.ok(found.ok && lines.has(found.line), `line ${found.ok && found.line} is not a block`);
  }
});

test("locateQuote is unmoved by a note already sitting above the block", () => {
  const plain = "First paragraph.\n\nSecond paragraph.\n";
  const annotated = "First paragraph.\n\n" + noteComment("bbb", "Fix.") + "\nSecond paragraph.\n";
  // The block moved down, and the answer moves with it rather than staying put.
  assert.equal(locate("Second paragraph", plain), 2);
  assert.equal(locate("Second paragraph", annotated), sourceBlocks(annotated)[1].line);
});

/** A renderer with one id-addressable page, for the note-segment tests below. */
const noteRenderer = () =>
  createRenderer(
    (slug) => (slug === "data/fdt-230" ? "FDT-230" : undefined),
    "data/pipedrive",
    (id) => (id === "2ikrbnpzudb7e" ? "data/fdt-230" : undefined)
  );

test("a note without a link is one plain segment", () => {
  const segments = noteSegments(noteRenderer(), "Overtaken by events.");
  assert.deepEqual(segments, [{ text: "Overtaken by events." }]);
});

test("a note's [[id:…]] link becomes a segment pointing at the live slug", () => {
  const segments = noteSegments(
    noteRenderer(),
    "Answered by [[id:2ikrbnpzudb7e|FDT-230]] on the 11th."
  );
  assert.deepEqual(segments, [
    { text: "Answered by " },
    { text: "FDT-230", href: "/data/fdt-230" },
    { text: " on the 11th." },
  ]);
});

test("a note's [[id:…#anchor]] link keeps the section it points at", () => {
  const segments = noteSegments(noteRenderer(), "[[id:2ikrbnpzudb7e#the-inventory|§ The inventory]]");
  assert.deepEqual(segments, [
    { text: "§ The inventory", href: "/data/fdt-230#the-inventory" },
  ]);
});

test("a note's Markdown link and <autolink> both become link segments", () => {
  const segments = noteSegments(
    noteRenderer(),
    "[rejected](https://example.test/browse/FDT-130) — see <https://example.test/docs>"
  );
  assert.deepEqual(segments, [
    { text: "rejected", href: "https://example.test/browse/FDT-130" },
    { text: " — see " },
    { text: "https://example.test/docs", href: "https://example.test/docs" },
  ]);
});

test("a note's portable _assets/ link is scoped to its own space", () => {
  const segments = noteSegments(noteRenderer(), "[the export](_assets/budget.pdf)", "data");
  assert.deepEqual(segments, [{ text: "the export", href: "/data/_assets/budget.pdf" }]);
});

test("a note's line breaks survive segmenting, and its markup does not", () => {
  const segments = noteSegments(noteRenderer(), "**Closed** on the 11th.\n\nSee `raw_pipedrive`.");
  // pre-wrap draws the blank line, so the shape the author gave the note holds.
  assert.deepEqual(segments, [{ text: "Closed on the 11th.\n\nSee raw_pipedrive." }]);
});

test("an unresolvable [[id:…]] in a note is still a segment, not swallowed", () => {
  const segments = noteSegments(noteRenderer(), "See [[id:ghost|the missing page]].");
  assert.deepEqual(segments, [
    { text: "See " },
    { text: "the missing page", href: "/id:ghost" },
    { text: "." },
  ]);
});

test("isGalleryImageSrc: an image in a space's _assets/, and nothing else", () => {
  for (const src of ["_assets/plot.png", "_assets/figures/plot.png", "/kb25/_assets/plot.png", "/other/_assets/a%20b.png", "./_assets/plot.png"]) {
    assert.equal(isGalleryImageSrc(src), true, src);
  }
  for (const src of [
    // Another site, however a browser is led there.
    "https://attacker.example/p.png?d=secret",
    "HTTP://attacker.example/p.png",
    "//attacker.example/p.png",
    "\\\\attacker.example/p.png",
    "/\\attacker.example/p.png",
    "ht\ttps://attacker.example/p.png",
    "ftp://attacker.example/p.png",
    // crescent, but not an image in a gallery: a GET with side effects among them.
    "/_instructions?space=kb25",
    "/_chat/status?fresh=1",
    "/kb25/_assets/../../_instructions?space=kb25",
    "/kb25/_assets/",
    "../_assets/plot.png",
    "plot.png",
    // An image that is no file at all.
    "data:image/png;base64,iVBORw0KGgo=",
  ]) {
    assert.equal(isGalleryImageSrc(src), false, src);
  }
});

test("a page shows only its space's own images; any other is a link to it", () => {
  const html = render(
    "![plot](_assets/plot.png) ![status](https://attacker.example/p.png?d=SECRET) ![](//attacker.example/q.png) ![x](/_instructions?space=kb25)"
  );
  assert.match(html, /<img src="\/kb25\/_assets\/plot\.png" alt="plot">/);
  assert.doesNotMatch(html, /<img[^>]*(attacker\.example|_instructions)/);
  assert.match(html, /<a class="outside-image" href="https:\/\/attacker\.example\/p\.png\?d=SECRET">status<\/a>/);
  // With no alt text, the address itself is the link's text.
  assert.match(html, /<a class="outside-image" href="\/\/attacker\.example\/q\.png">\/\/attacker\.example\/q\.png<\/a>/);
  assert.match(html, /<a class="outside-image" href="\/_instructions\?space=kb25">x<\/a>/);
});

test("a data: image shows as its alt text, and a widget is still a widget", () => {
  const html = render("![a dot](data:image/png;base64,iVBORw0KGgo=)\n\n![handshake](_assets/tcp.html =x300)");
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /<span class="outside-image">a dot<\/span>/);
  assert.match(html, /<iframe class="widget-frame" src="\/_embed\/kb25\/_assets\/tcp\.html"/);
});

test("a chat reply's renderer, with no page, shows the same images the same way", () => {
  const html = createRenderer(() => undefined, "").render("![status](https://attacker.example/p.png) ![plot](/kb25/_assets/plot.png)");
  assert.match(html, /<a class="outside-image" href="https:\/\/attacker\.example\/p\.png">status<\/a>/);
  assert.match(html, /<img src="\/kb25\/_assets\/plot\.png" alt="plot">/);
});

test("an image shown as a link has its text and address escaped", () => {
  const html = render('![a "quote" <b>](https://x.example/"onerror=alert(1)//)');
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /<b>/);
  assert.doesNotMatch(html, /" ?onerror=/);
});

test("feedback #134: bare text never becomes a link, however much it looks like an address", () => {
  const html = render(
    "| deal.id | organization.name |\n|---|---|\n| 1 | Alfa |\n\n" +
      "See README.md, setup.py, example.com, www.example.com, https://example.com/docs and someone@example.com."
  );
  assert.doesNotMatch(html, /<a /);
  assert.match(html, /<th>deal\.id<\/th>/);
  assert.match(html, /<th>organization\.name<\/th>/);
  assert.match(html, /https:\/\/example\.com\/docs and someone@example\.com\./);
});

test("a link written as one, [text](url) or <url>, is still a link", () => {
  const html = render("[The docs](https://example.com/docs), <https://example.org> and <someone@example.com>.");
  assert.match(html, /<a href="https:\/\/example\.com\/docs">The docs<\/a>/);
  assert.match(html, /<a href="https:\/\/example\.org">https:\/\/example\.org<\/a>/);
  assert.match(html, /<a href="mailto:someone@example\.com">someone@example\.com<\/a>/);
});

test("plainText reads a body as its words, with no Markdown left in them", () => {
  const body = [
    "## Pages {#pages}",
    "",
    "The outermost electron's *spin*, **so** `s`, and a [link](https://example.com).",
    "",
    "- one item",
    "1. another &amp; more",
    "",
    "| Year | Who |",
    "|---|---|",
    "| 1982 | Aspect, Dalibard and Roger |",
    "",
    "> quoted",
  ].join("\n");
  assert.equal(
    plainText(body),
    "Pages The outermost electron's spin, so s, and a link. one item another & more " +
      "Year Who 1982 Aspect, Dalibard and Roger quoted"
  );
});

test("plainText reads a [[link]] as the title the page shows for it", () => {
  const titles = new Map([["qm/bell-tests", "Bell tests"], ["qm/spin", "Spin"]]);
  const ids = new Map([["1jsq9b2ynumqz", "qm/bell-tests"]]);
  const text = plainText(
    "See [[id:1jsq9b2ynumqz]], [[spin]], [[spin|the spin page]] and [[id:gone]].",
    (slug) => titles.get(slug),
    "qm/entanglement",
    (id) => ids.get(id)
  );
  assert.equal(text, "See Bell tests, Spin, the spin page and gone.");
});

test("plainText leaves out diagrams and display math, and keeps code and inline TeX", () => {
  const body = [
    "```mermaid",
    "graph TD",
    "  C --> E[Spin]",
    "```",
    "",
    "$$",
    "S = 2\\sqrt{2}",
    "$$",
    "",
    "measured $S = 2.42 \\pm 0.20$ with spins",
    "",
    "```sh",
    "kubectl rollout restart",
    "```",
    "",
    "    indented code",
  ].join("\n");
  assert.equal(
    plainText(body),
    "measured S = 2.42 \\pm 0.20 with spins kubectl rollout restart indented code"
  );
});

test("plainText keeps the quotes and dashes the source has", () => {
  // A query typed with a straight apostrophe has to find its place in it.
  assert.equal(plainText(`can't -- "so" (c)...`), `can't -- "so" (c)...`);
});

test(":::details renders a collapsible section with its title and Markdown body", () => {
  const html = render(":::details How do I *install* it?\nRun the **command**.\n\n- a\n- b\n:::\n\nAfter.");
  assert.match(html, /^<details class="details-block"[^>]*>\n<summary>How do I <em>install<\/em> it\?<\/summary>\n<p>Run the <strong>command<\/strong>\.<\/p>/);
  assert.match(html, /<li>b<\/li>\n<\/ul>\n<\/details>\n<p[^>]*>After\.<\/p>/);
  assert.doesNotMatch(html, /:::/);
});

test(":::details with no title is titled Details, and one left open runs to the end", () => {
  assert.match(render(":::details\nhidden\n:::"), /<summary>Details<\/summary>\n<p>hidden<\/p>\n<\/details>/);
  assert.match(render("before\n\n:::details Open\nrest of page"), /<summary>Open<\/summary>\n<p>rest of page<\/p>\n<\/details>\n?$/);
});

test(":::details nests, and a ::: inside a code fence does not close it", () => {
  const nested = render(":::details Outer\nouter\n\n:::details Inner\ninner\n:::\n\nback in outer\n:::\n\nafter");
  assert.match(nested, /<summary>Inner<\/summary>\n<p>inner<\/p>\n<\/details>\n<p>back in outer<\/p>\n<\/details>\n<p[^>]*>after<\/p>/);
  const fenced = render(":::details Example\n```markdown\n:::details Not real\n:::\n```\nstill inside\n:::\nafter");
  assert.match(fenced, /:::details Not real\n:::\n<\/code><\/pre>\n<p>still inside<\/p>\n<\/details>/);
});

test(":::details interrupts a paragraph, and only the details keyword opens one", () => {
  assert.match(render("a paragraph\n:::details T\nx\n:::"), /<p[^>]*>a paragraph<\/p>\n<details/);
  assert.doesNotMatch(render(":::detailsX\nplain\n:::"), /<details/);
  assert.doesNotMatch(render("    :::details indented code\n    :::"), /<details/);
});

test(":::details is one top-level block for notes, with its headings still sections", () => {
  const body = ":::details Derivation\n## Step one\n\ntext\n:::\n\nAfter.";
  assert.deepEqual(sourceBlocks(body).map((block) => block.line), [0, 6]);
  assert.match(render(body), /<details class="details-block" data-src-line="0"/);
  assert.ok(extractSections(body).some((section) => section.text === "Step one"));
});

test(":::tabs renders a panel under its title for each @tab line", () => {
  const html = render(":::tabs\nPick one:\n@tab Windows\nRun **this**.\n\n@tab macOS $x$\nRun that.\n@tab\nthird\n:::\nafter");
  assert.match(html, /^<div class="tabs-block"[^>]*>\n<p>Pick one:<\/p>\n<section class="tabs-panel">\n<div class="tabs-label">Windows<\/div>\n<p>Run <strong>this<\/strong>\.<\/p>\n<\/section>/);
  assert.match(html, /<div class="tabs-label">macOS <span class="katex">/);
  assert.match(html, /<div class="tabs-label">Tab 3<\/div>\n<p>third<\/p>\n<\/section>\n<\/div>\n<p[^>]*>after<\/p>/);
  assert.doesNotMatch(html, /@tab|:::/);
});

test(":::tabs splits only on its own @tab lines, not in code or a nested block", () => {
  const html = render(":::tabs\n@tab One\n```\n@tab fake\n:::\n```\n:::details Inside\n@tab not mine\n:::\n@tab Two\ny\n:::");
  assert.equal(html.match(/class="tabs-panel"/g)?.length, 2);
  assert.match(html, /<code>@tab fake\n:::\n<\/code>/);
  assert.match(html, /<p>@tab not mine<\/p>\n<\/details>\n<\/section>/);
});

test(":::tabs is one top-level block for notes", () => {
  assert.deepEqual(sourceBlocks(":::tabs\n@tab A\na\n\n@tab B\nb\n:::\n\nAfter.").map((block) => block.line), [0, 8]);
});

test(":::columns renders a column per @col line, titled only when given", () => {
  const html = render(":::columns\n@col Before\n- a\n@col\nno title\n:::\nafter");
  assert.match(html, /^<div class="columns-block"[^>]*>\n<section class="columns-col">\n<div class="columns-label">Before<\/div>\n<ul>/);
  assert.match(html, /<section class="columns-col">\n<p>no title<\/p>\n<\/section>\n<\/div>\n<p[^>]*>after<\/p>/);
  assert.doesNotMatch(html, /@col|:::/);
});

test(":::columns and :::tabs nest in each other", () => {
  const html = render(":::columns\n@col Left\n:::tabs\n@tab A\na\n@col not mine\n:::\n@col Right\nb\n:::");
  assert.equal(html.match(/class="columns-col"/g)?.length, 2);
  assert.match(html, /<p>a\n@col not mine<\/p>\n<\/section>\n<\/div>\n<\/section>/);
});
