import { test } from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { Content, type TreeFilter } from "./content.js";
import { countWidgets, spaceStats } from "./space-overview.js";
import { makeTempKb, trySymlink, type TempKb } from "./test-helpers.js";

async function withSpace(
  run: (ctx: { kb: TempKb; content: Content; assets: string }) => Promise<void>
): Promise<void> {
  const kb = await makeTempKb();
  try {
    const content = new Content(kb.dir);
    await content.createSpace("Docs");
    await run({ kb, content, assets: path.join(kb.dir, "docs", "_assets") });
  } finally {
    await kb.cleanup();
  }
}

const diagram = (kind: string) => `\`\`\`mermaid\n${kind}\n\`\`\`\n`;

/** A space's numbers, from the KB's tree walked with `filter`, as the hub reads them. */
async function statsOf(content: Content, space: string, filter: TreeFilter = "live") {
  return spaceStats(content, space, await content.tree(filter));
}

/** How many Mermaid diagrams a space's pages draw, as the hub counts them. */
async function diagramsIn(content: Content, space: string, filter: TreeFilter = "live"): Promise<number> {
  return (await statsOf(content, space, filter)).diagrams;
}

test("spaceStats: diagrams: every diagram on the space's pages, its home page included", async () => {
  await withSpace(async ({ kb, content }) => {
    await fs.writeFile(
      path.join(kb.dir, "docs", "index.md"),
      `---\ntitle: Docs\n---\n\n${diagram("flowchart LR")}`
    );
    await content.createPage("docs", "Guide", `# Guide\n\n${diagram("pie")}\n${diagram("graph TD")}`);
    await content.createPage("docs/guide", "Intro", `# Intro\n\n${diagram("sequenceDiagram")}`);
    await content.createFolder("docs", "Runbooks");
    await content.createPage("docs/runbooks", "Deploy", "# Deploy\n\n```sh\nnpm start\n```\n");

    assert.equal(await diagramsIn(content, "docs"), 4);
  });
});

test("spaceStats: diagrams: an archived page's diagrams count only where archived pages do", async () => {
  await withSpace(async ({ content }) => {
    await content.createPage("docs", "Kept", diagram("pie"));
    await content.createPage("docs", "Old", diagram("pie"));
    await content.updateArchive("docs/old", true);

    assert.equal(await diagramsIn(content, "docs"), 1);
    assert.equal(await diagramsIn(content, "docs", "all"), 2);
  });
});

test("spaceStats: diagrams: a page that cannot be read draws none", async () => {
  await withSpace(async ({ kb, content }) => {
    await content.createPage("docs", "Good", diagram("pie"));
    await fs.writeFile(path.join(kb.dir, "docs", "broken.md"), `---\ntitle: [unclosed\n---\n\n${diagram("pie")}`);

    assert.equal(await diagramsIn(content, "docs"), 1);
  });
});

/** An inline note of the given kind, on its own line above the block it is left on. */
const note = (kind: string, quote: string, text: string) =>
  `\n<!-- kb25:note kind=${kind}\n> ${quote}\n\n${text}\n-->\n${quote}\n`;
const task = (quote: string, text: string) => note("task", quote, text);

test("spaceStats: pages, images, widgets, open tasks and labels, the home page's tasks and labels included", async () => {
  await withSpace(async ({ kb, content, assets }) => {
    await fs.writeFile(
      path.join(kb.dir, "docs", "index.md"),
      `---\ntitle: Docs\nlabels: [Draft]\n---\n\nStart ${task("here", "write the intro")}.\n`
    );
    await content.createPage("docs", "Guide", `# Guide\n\n${task("one", "a")} and ${task("two", "b")}\n`);
    await content.createPage("docs/guide", "Intro", "# Intro\n");
    await content.createFolder("docs", "Runbooks");
    await content.createPage("docs/runbooks", "Deploy", `# Deploy\n${note("remark", "ship", "not a task")}`);
    await content.setLabels("docs/guide", ["Draft", "Review"]);
    await fs.mkdir(assets, { recursive: true });
    await fs.writeFile(path.join(kb.dir, "docs", "_labels.json"), JSON.stringify({ labels: [{ name: "Unused", color: "blue" }] }));
    await fs.writeFile(path.join(assets, "a.png"), "png");
    await fs.writeFile(path.join(assets, "b.jpg"), "jpg");
    await fs.writeFile(path.join(assets, "orbit.html"), "<p>orbit</p>");

    assert.deepEqual(await statsOf(content, "docs"), {
      // Guide, Intro and Deploy: neither the home page nor the folder.
      pages: 3,
      diagrams: 0,
      images: 2,
      widgets: 1,
      // A remark asks for nothing, so it is not one.
      tasks: 3,
      // The home page and Guide.
      labelledPages: 2,
      // Unused from the palette, and Draft and Review, which only pages carry.
      labels: 3,
    });
  });
});

test("spaceStats: an archived page's tasks and labels count only where archived pages do", async () => {
  await withSpace(async ({ content }) => {
    await content.createPage("docs", "Kept", task("a", "b"));
    await content.createPage("docs", "Old", task("c", "d"));
    await content.setLabels("docs/old", ["Draft"]);
    await content.updateArchive("docs/old", true);

    const live = await statsOf(content, "docs");
    assert.deepEqual([live.pages, live.tasks, live.labelledPages], [1, 1, 0]);
    const all = await statsOf(content, "docs", "all");
    assert.deepEqual([all.pages, all.tasks, all.labelledPages], [2, 2, 1]);
  });
});

test("spaceStats: one tree serves every space, each counting only its own", async () => {
  await withSpace(async ({ content }) => {
    await content.createSpace("Notes");
    await content.createPage("docs", "A", diagram("pie"));
    await content.createPage("notes", "B", task("x", "y"));
    await content.createPage("notes", "C", "# C\n");

    const top = await content.tree("live");
    const docs = await spaceStats(content, "docs", top);
    const notes = await spaceStats(content, "notes", top);
    assert.deepEqual([docs.pages, docs.diagrams, docs.tasks], [1, 1, 0]);
    assert.deepEqual([notes.pages, notes.diagrams, notes.tasks], [2, 0, 1]);
  });
});

test("spaceStats: a space the tree leaves out has no pages", async () => {
  await withSpace(async ({ content }) => {
    await content.createPage("docs", "A", task("x", "y"));
    assert.deepEqual(await spaceStats(content, "docs", []), {
      pages: 0,
      diagrams: 0,
      images: 0,
      widgets: 0,
      tasks: 0,
      labelledPages: 0,
      labels: 0,
    });
  });
});

test("countWidgets: the HTML files in _assets, subfolders included, and nothing else", async () => {
  await withSpace(async ({ content, assets }) => {
    await fs.mkdir(path.join(assets, "figures"), { recursive: true });
    await fs.writeFile(path.join(assets, "tcp.html"), "<p>tcp</p>");
    await fs.writeFile(path.join(assets, "figures", "Orbit.HTML"), "<p>orbit</p>");
    await fs.writeFile(path.join(assets, "flow.svg"), "<svg/>");
    await fs.writeFile(path.join(assets, "table.csv"), "a,b\n");
    await fs.writeFile(path.join(assets, "notes.htm"), "<p>not a widget</p>");
    await fs.writeFile(path.join(assets, ".draft.html"), "<p>hidden</p>");

    assert.equal(await countWidgets(content, "docs"), 2);
  });
});

test("countWidgets: a space without _assets, or no space at all, has none", async () => {
  await withSpace(async ({ content, assets }) => {
    await fs.rm(assets, { recursive: true, force: true });
    assert.equal(await countWidgets(content, "docs"), 0);
    assert.equal(await countWidgets(content, "missing"), 0);
    assert.equal(await countWidgets(content, "../docs"), 0);
  });
});

test("countWidgets: follows no symbolic link, to a file or a folder", async (t) => {
  await withSpace(async ({ kb, content, assets }) => {
    const outside = path.join(kb.dir, "..", `${path.basename(kb.dir)}-outside`);
    await fs.mkdir(outside, { recursive: true });
    await fs.mkdir(assets, { recursive: true });
    try {
      await fs.writeFile(path.join(outside, "secret.html"), "<p>secret</p>");
      const linked =
        (await trySymlink(path.join(outside, "secret.html"), path.join(assets, "secret.html"), "file")) &&
        (await trySymlink(outside, path.join(assets, "linked"), "dir"));
      if (!linked) return t.skip("this system makes no file links");
      assert.equal(await countWidgets(content, "docs"), 0);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });
});
