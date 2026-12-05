import { test } from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { Content } from "./content.js";
import { excerptFor, normalizeText, scorePage, searchPages, searchTokens } from "./search.js";
import { extractSections } from "./markdown.js";
import { makeTempKb, type TempKb } from "./test-helpers.js";

function page(fields: {
  slug?: string;
  title?: string;
  body?: string;
  tags?: string[];
  summary?: string;
}) {
  return {
    slug: fields.slug ?? "space/page",
    fsPath: "/tmp/space/page.md",
    body: fields.body ?? "",
    data: {
      title: fields.title ?? "Page",
      tags: fields.tags,
      summary: fields.summary,
    },
  };
}

test("normalizeText lowercases and collapses whitespace runs", () => {
  assert.equal(normalizeText("  Deploy\n\tThe   App "), "deploy the app");
});

test("searchTokens splits on whitespace and drops empties", () => {
  assert.deepEqual(searchTokens("  Deploy   Runbook "), ["deploy", "runbook"]);
  assert.deepEqual(searchTokens("   "), []);
});

test("scorePage requires every token to match somewhere (AND, not OR)", () => {
  const both = page({ title: "Deploy Runbook", body: "how to ship" });
  const one = page({ title: "Deploy Notes", body: "how to ship" });
  assert.ok(scorePage("deploy runbook", both) > 0);
  assert.equal(scorePage("deploy runbook", one), 0, "a page missing a token must not match");
});

test("scorePage ranks title over slug over summary over tag over body", () => {
  const query = "deploy";
  const title = scorePage(query, page({ title: "Deploy" }));
  const slug = scorePage(query, page({ title: "X", slug: "space/deploy" }));
  const summary = scorePage(query, page({ title: "X", summary: "deploy" }));
  const tag = scorePage(query, page({ title: "X", tags: ["deploy"] }));
  const body = scorePage(query, page({ title: "X", body: "deploy" }));

  // Relative order only — absolute weights are free to be retuned. Note tags
  // rank below summaries despite the higher per-token weight: every field except
  // tags also earns a whole-query bonus.
  assert.ok(title > slug, "title beats slug");
  assert.ok(slug > summary, "slug beats summary");
  assert.ok(summary > tag, "summary beats tag");
  assert.ok(tag > body, "tag beats body");
});

test("scorePage treats regex metacharacters literally", () => {
  const dotted = page({ title: "X", body: "version a.b released" });
  const plain = page({ title: "X", body: "version aXb released" });
  assert.ok(scorePage("a.b", dotted) > 0);
  assert.equal(scorePage("a.b", plain), 0, "the dot must not act as a wildcard");
  // Characters that would throw inside a RegExp are inert here.
  assert.equal(scorePage("c++", page({ title: "X", body: "written in c++" })) > 0, true);
  assert.equal(scorePage("(x", page({ title: "X", body: "call (x)" })) > 0, true);
});

test("excerptFor windows the body around the query even when a summary exists", () => {
  const body = `${"filler ".repeat(40)}the deploy script runs here${" trailing".repeat(40)}`;
  const excerpt = excerptFor("deploy", body, "A short summary");

  assert.match(excerpt, /deploy/, "the matched term must appear in the excerpt");
  assert.doesNotMatch(excerpt, /A short summary/, "the summary must not shadow the match");
  assert.match(excerpt, /^\.\.\./, "a window taken from mid-body is prefixed");
  assert.match(excerpt, /\.\.\.$/, "a truncated tail is suffixed");
});

test("excerptFor falls back to the summary when the query only hit metadata", () => {
  // The query matched the title/tags, so there is nothing to centre on in the body.
  assert.equal(excerptFor("deploy", "unrelated prose", "A short summary"), "A short summary");
  // With no summary either, it opens at the top of the body and is not prefixed.
  assert.equal(excerptFor("deploy", "unrelated prose"), "unrelated prose");
  assert.equal(excerptFor("deploy", ""), "");
});

test("excerptFor collapses newlines and stays within the window", () => {
  const excerpt = excerptFor("deploy", `line one\n\nthe deploy step\n\n${"x".repeat(500)}`);
  assert.doesNotMatch(excerpt, /\n/);
  assert.ok(excerpt.length <= 226, `expected a clamped excerpt, got ${excerpt.length}`);
});

test("excerptFor keeps only `lead` characters before the match", () => {
  const body = `${"word ".repeat(40)}the bridge is closed`;
  const excerpt = excerptFor("bridge", body, undefined, 24);
  const before = excerpt.slice(3, excerpt.indexOf("bridge"));
  assert.match(excerpt, /^\.\.\./);
  assert.ok(before.length <= 24, `expected at most 24 characters before the match, got ${before.length}`);
});

test("excerptFor still keeps 80 characters of lead by default", () => {
  const body = `${"word ".repeat(40)}the bridge is closed`;
  const excerpt = excerptFor("bridge", body);
  const before = excerpt.slice(3, excerpt.indexOf("bridge"));
  assert.ok(before.length > 70 && before.length <= 80, `expected about 80 characters of lead, got ${before.length}`);
});

test("excerptFor starts a mid-body window on a word, not inside one", () => {
  const body = "Downloaded tiles, streamed in one kilometre tiles over Charles Bridge";
  for (let lead = 1; lead < 40; lead += 1) {
    const excerpt = excerptFor("bridge", body, undefined, lead);
    const shown = excerpt.replace(/^\.\.\./, "");
    assert.ok(body.includes(` ${shown}`), `lead ${lead} cut a word: ${excerpt}`);
    assert.match(shown, /Bridge$/);
  }
});

test("excerptFor finds the match at its real place after a capital dotted İ", () => {
  // İ lowercases to two code units, so an index into the lowercased body would
  // run one character past the match for each İ before it.
  const body = "İl İçin İş ".repeat(10) + "and the köprü is closed";
  assert.match(excerptFor("köprü", body, undefined, 24), /köprü/);
  assert.match(excerptFor("köprü", body), /köprü/);

  for (const count of [15, 30, 60, 90]) {
    const many = "İ ".repeat(count) + "the bridge is closed";
    const excerpt = excerptFor("bridge", many, undefined, 24);
    assert.match(excerpt, /bridge/, `${count} İ's before the match: ${excerpt}`);
    assert.ok(excerpt.indexOf("bridge") <= 3 + 24, `${count} İ's: ${excerpt}`);
  }
});

test("excerptFor maps the match back past İ and two-unit characters together", () => {
  // 𝐀 is one character in two code units; mixed with İ, the body is lowercased
  // a character at a time, and both must count right.
  const body = "İ 𝐀 ".repeat(30) + "the bridge is closed";
  const excerpt = excerptFor("bridge", body, undefined, 24);
  assert.match(excerpt, /bridge/);
  assert.ok(excerpt.indexOf("bridge") <= 3 + 24, excerpt);
});

test("excerptFor keeps a partial word when no space comes before the match", () => {
  const body = `${"x".repeat(60)}bridge`;
  const excerpt = excerptFor("bridge", body, undefined, 10);
  assert.equal(excerpt, `...${"x".repeat(10)}bridge`);
});

/** A space plus a couple of pages, enough to exercise scoping and filters. */
async function seed(dir: string): Promise<Content> {
  const content = new Content(dir);
  await content.createSpace("Docs");
  await content.createSpace("Other");
  return content;
}

test("searchPages matches body text, not just titles", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    await content.createPage("docs", "Unrelated Title", "the deploy script lives here");

    const hits = await searchPages(content, "deploy", { space: "docs" });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].title, "Unrelated Title");
    assert.match(hits[0].excerpt, /deploy/);
  } finally {
    await kb.cleanup();
  }
});

test("searchPages passes excerptLead through to each hit's excerpt", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    await content.createPage("docs", "Late Match", `${"filler text ".repeat(20)}then the deploy script`);

    const [short] = await searchPages(content, "deploy", { space: "docs", excerptLead: 24 });
    const [long] = await searchPages(content, "deploy", { space: "docs" });
    assert.ok(short.excerpt.indexOf("deploy") <= 3 + 24, short.excerpt);
    assert.ok(long.excerpt.indexOf("deploy") > 3 + 70, long.excerpt);
  } finally {
    await kb.cleanup();
  }
});

test("searchPages scoped to a space excludes other spaces", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    await content.createPage("docs", "Deploy Here", "body");
    await content.createPage("other", "Deploy There", "body");

    const scoped = await searchPages(content, "deploy", { space: "docs" });
    assert.deepEqual(
      scoped.map((h) => h.slug),
      ["docs/deploy-here"]
    );

    const unscoped = await searchPages(content, "deploy", { limit: 50 });
    assert.equal(unscoped.length, 2, "an unscoped search still spans both spaces");
  } finally {
    await kb.cleanup();
  }
});

test("searchPages scoped to a space can find the space's own landing page", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);

    // Content.spaceTree omits the space home, so this is the case that would
    // otherwise be unreachable from the sidebar box.
    const hits = await searchPages(content, "docs", { space: "docs" });
    assert.ok(
      hits.some((h) => h.slug === "docs"),
      "the space landing page should be searchable within its own space"
    );
  } finally {
    await kb.cleanup();
  }
});

test("searchPages skips folders even when their title matches", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    await content.createFolder("docs", "Deploy");

    const hits = await searchPages(content, "deploy", { space: "docs" });
    assert.deepEqual(hits, [], "a folder is a pure container with nothing to match");
  } finally {
    await kb.cleanup();
  }
});

test("searchPages honours the archive filter", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    const created = await content.createPage("docs", "Deploy Runbook", "body");
    await content.updateArchive(created.slug, true);

    assert.deepEqual(await searchPages(content, "deploy runbook", { space: "docs" }), []);

    const all = await searchPages(content, "deploy runbook", { space: "docs", filter: "all" });
    assert.deepEqual(
      all.map((h) => h.slug),
      ["docs/deploy-runbook"]
    );
    assert.equal(all[0].archived, true);
  } finally {
    await kb.cleanup();
  }
});

test("searchPages sorts by score then title, and honours limit", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    await content.createPage("docs", "Deploy Runbook", "no match in body");
    // Same scoring shape as the page above, so the tie breaks on title.
    await content.createPage("docs", "Deploy Guide", "no match in body");
    await content.createPage("docs", "Notes", "mentions deploy once");

    const hits = await searchPages(content, "deploy", { space: "docs", limit: 50 });
    assert.deepEqual(
      hits.map((h) => h.title),
      ["Deploy Guide", "Deploy Runbook", "Notes"],
      "title hits outrank the body-only hit, and the tie sorts by title"
    );

    const capped = await searchPages(content, "deploy", { space: "docs", limit: 2 });
    assert.equal(capped.length, 2);
  } finally {
    await kb.cleanup();
  }
});

test("searchPages survives a page with invalid frontmatter", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    await content.createPage("docs", "Deploy Runbook", "body");
    // No title: parsePage throws for this file, and the walk must not take the
    // whole search down with it.
    await fs.writeFile(
      path.join(kb.dir, "docs", "broken.md"),
      "---\ntags: [x]\n---\n\ndeploy\n",
      "utf8"
    );

    const hits = await searchPages(content, "deploy", { space: "docs", limit: 50 });
    assert.ok(hits.some((h) => h.slug === "docs/deploy-runbook"));
    assert.ok(!hits.some((h) => h.slug === "docs/broken"));
  } finally {
    await kb.cleanup();
  }
});

test("searchPages returns nothing for a blank query or an unknown space", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    await content.createPage("docs", "Deploy Runbook", "body");

    assert.deepEqual(await searchPages(content, "   ", { space: "docs" }), []);
    assert.deepEqual(await searchPages(content, "deploy", { space: "nope" }), []);
    // spaceKeyOf keeps a traversal attempt from ever reaching the filesystem.
    assert.deepEqual(await searchPages(content, "deploy", { space: "../etc" }), []);
  } finally {
    await kb.cleanup();
  }
});

test("inline notes are not searchable and never leak into an excerpt", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    await content.createPage(
      "docs",
      "Deploy",
      "<!-- kb25:note id=aaa kind=task\n> the queue\n\nMention zookeeper here.\n-->\nWatch the queue drain."
    );

    // A word that appears only inside the note must not match the page.
    assert.deepEqual(await searchPages(content, "zookeeper", { space: "docs" }), []);

    // ...and the excerpt for a real hit shows prose, not comment syntax.
    const hits = await searchPages(content, "queue", { space: "docs" });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].excerpt, "Watch the queue drain.");
    assert.doesNotMatch(hits[0].excerpt, /kb25:note|-->/);
  } finally {
    await kb.cleanup();
  }
});

test("a body hit reports the section it was found under", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    await content.createPage(
      "docs",
      "Runbook",
      "Intro line.\n\n## Rolling back\n\nturn the flag off\n\n## Retention\n\nkeep for 30 days\n"
    );

    const hits = await searchPages(content, "retention", { space: "docs" });
    assert.equal(hits.length, 1);
    assert.deepEqual(hits[0].section, { anchor: "retention", text: "Retention" });
  } finally {
    await kb.cleanup();
  }
});

test("a term in a link's address earlier on the page does not place the match", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    await content.createPage(
      "docs",
      "Runbook",
      "## Sources\n\nSee [the policy](https://example.com/retention-policy).\n\n## Retention\n\nkeep for 30 days\n"
    );

    const [hit] = await searchPages(content, "retention", { space: "docs" });
    assert.deepEqual(hit.section, { anchor: "retention", text: "Retention" });
  } finally {
    await kb.cleanup();
  }
});

test("the reported anchor is the one the renderer gives that heading", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    const body = "## Retention\n\nfirst\n\n## Retention\n\nkeep the ledger for 30 days\n";
    await content.createPage("docs", "Runbook", body);

    const hits = await searchPages(content, "ledger", { space: "docs" });
    // The match is under the *second* "Retention", so it must report the
    // de-duplicated anchor rather than the bare one.
    assert.equal(hits[0].section?.anchor, "retention-2");
    assert.ok(extractSections(body).some((s) => s.anchor === "retention-2"));
  } finally {
    await kb.cleanup();
  }
});

test("a match above the first heading, or on the title alone, reports no section", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    await content.createPage("docs", "Preamble", "orphan text\n\n## Later\n\nmore\n");
    await content.createPage("docs", "Widgets", "nothing relevant here\n");

    const above = await searchPages(content, "orphan", { space: "docs" });
    assert.equal(above[0].section, undefined);

    const titleOnly = await searchPages(content, "widgets", { space: "docs" });
    assert.equal(titleOnly[0].section, undefined);
  } finally {
    await kb.cleanup();
  }
});

test("searchPages with labels keeps only pages carrying every one of them", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    const both = await content.createPage("docs", "Deploy Both", "deploy steps");
    const one = await content.createPage("docs", "Deploy One", "deploy steps");
    await content.createPage("docs", "Deploy None", "deploy steps");
    await content.setLabels(both.slug, ["Draft", "Ops"]);
    await content.setLabels(one.slug, ["Draft"]);

    const draft = await searchPages(content, "deploy", { space: "docs", labels: ["draft"] });
    assert.deepEqual(draft.map((h) => h.title).sort(), ["Deploy Both", "Deploy One"]);
    assert.deepEqual(
      draft.find((h) => h.slug === both.slug)?.labels,
      ["Draft", "Ops"]
    );

    const anded = await searchPages(content, "deploy", { space: "docs", labels: ["Draft", "OPS"] });
    assert.deepEqual(anded.map((h) => h.title), ["Deploy Both"]);

    const unfiltered = await searchPages(content, "deploy", { space: "docs", labels: [] });
    assert.equal(unfiltered.length, 3);
    assert.deepEqual(unfiltered.find((h) => h.title === "Deploy None")?.labels, []);
  } finally {
    await kb.cleanup();
  }
});

test("searchPages excerpts the page's text, not its Markdown", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    const target = await content.createPage("docs", "Bell tests", "body");
    const body = [
      "```mermaid",
      "graph TD",
      "  C --> E[Entanglement]",
      "```",
      "",
      `Local theories fail: see [[id:${target.id}]]. *Entanglement* still can't carry a message.`,
      "",
      "| Year | Who |",
      "|---|---|",
    ].join("\n");
    await content.createPage("docs", "Entangled pairs", body);

    const [hit] = await searchPages(content, "entanglement", { space: "docs", excerptLead: 24 });
    assert.equal(hit.title, "Entangled pairs");
    assert.equal(hit.excerpt, "...fail: see Bell tests. Entanglement still can't carry a message. Year Who");
  } finally {
    await kb.cleanup();
  }
});

test("feedback #101: searchPages matches the page's text, never the Markdown syntax around it", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    const target = await content.createPage("docs", "Bell tests", "body");
    const body = [
      `See [[id:${target.id}]] and [the paper](https://example.com/aspect-1982).`,
      "",
      "::: details Show the setup",
      "Polarisers at two angles.",
      ":::",
      "",
      "![Detector](_assets/detector-diagram.png)",
    ].join("\n");
    await content.createPage("docs", "Experiments", body);

    // Link ids, block markers, addresses and asset paths are not on the page.
    for (const syntax of ["[[id", target.id!, ":::", "details", "example.com", "aspect-1982", "_assets", "detector-diagram"]) {
      const slugs = (await searchPages(content, syntax, { space: "docs" })).map((hit) => hit.slug);
      assert.ok(!slugs.includes("docs/experiments"), `"${syntax}" found the page by its syntax`);
    }
    // What the page shows for them still is: a link's title and text, a block's summary, an image's alt text.
    for (const shown of ["bell tests", "the paper", "show the setup", "polarisers", "detector"]) {
      const slugs = (await searchPages(content, shown, { space: "docs" })).map((hit) => hit.slug);
      assert.ok(slugs.includes("docs/experiments"), `"${shown}" did not find the page`);
    }
  } finally {
    await kb.cleanup();
  }
});

test("feedback #101: a link reads as its target's current title, after the target is renamed", async () => {
  const kb: TempKb = await makeTempKb();
  try {
    const content = await seed(kb.dir);
    const target = await content.createPage("docs", "Bell tests", "body");
    await content.createPage("docs", "Experiments", `See [[id:${target.id}]].`);
    const finds = async (query: string) =>
      (await searchPages(content, query, { space: "docs" })).some((hit) => hit.slug === "docs/experiments");
    assert.equal(await finds("bell"), true);

    const raw = await content.loadRaw(target.slug);
    await content.updateRaw(target.slug, raw!.raw.replace(/^title: .*$/m, "title: CHSH inequality"));
    assert.equal(await finds("chsh"), true);
    assert.equal(await finds("bell"), false);
  } finally {
    await kb.cleanup();
  }
});
