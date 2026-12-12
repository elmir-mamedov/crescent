import { test } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { Content } from "./content.js";
import { splitFrontmatter } from "./frontmatter.js";
import { makeGit } from "./git.js";
import { makeKbWrites } from "./kb-writes.js";
import { sourceBlocks } from "./markdown.js";
import { parseNotes, type Note } from "./notes.js";
import { registerFormParser } from "./server/http.js";
import { registerNoteRoutes } from "./server/notes.js";
import { makeTempKb } from "./test-helpers.js";

/** The notes route over a throwaway KB with one page, docs/page, of one paragraph. */
async function withNotes(
  run: (ctx: {
    post: (fields: Record<string, string>) => Promise<number>;
    notes: () => Promise<Note[]>;
  }) => Promise<void>
): Promise<void> {
  const kb = await makeTempKb();
  const app = Fastify();
  try {
    const content = new Content(kb.dir);
    const writes = makeKbWrites({ content, git: makeGit(kb.dir), via: "test" });
    await writes.createSpace("Docs");
    await writes.createPage("docs", "Page", "The phrase worth keeping.\n");
    registerFormParser(app);
    registerNoteRoutes(app, { username: "elmir", content, writes });

    const body = async () => splitFrontmatter((await content.loadRaw("docs/page"))!.raw).body;
    const post = async (fields: Record<string, string>) => {
      const res = await app.inject({
        method: "POST",
        url: "/_notes/docs/page",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        payload: new URLSearchParams(fields).toString(),
      });
      return res.statusCode;
    };
    // The page's one paragraph, which every note here is aimed at.
    const [anchor] = sourceBlocks(await body());
    await run({
      post: (fields) => post({ line: String(anchor.line), hash: anchor.hash, ...fields }),
      notes: async () => parseNotes(await body()),
    });
  } finally {
    await app.close();
    await kb.cleanup();
  }
}

test("notes route: a highlight is saved as the mark alone, words sent with it dropped", async () => {
  await withNotes(async ({ post, notes }) => {
    // A page opened before highlights lost their text box can still send some.
    assert.equal(await post({ op: "add", kind: "highlight", quote: "phrase worth", text: "Why I liked it." }), 200);
    assert.deepEqual(
      (await notes()).map((note) => [note.kind, note.quote, note.text]),
      [["highlight", "phrase worth", ""]]
    );
  });
});

test("notes route: a highlight with no quote is refused, having neither words nor a mark", async () => {
  await withNotes(async ({ post, notes }) => {
    assert.equal(await post({ op: "add", kind: "highlight", quote: "", text: "Words alone." }), 400);
    assert.deepEqual(await notes(), []);
  });
});

test("notes route: a note retyped as a highlight drops its words, whatever is sent", async () => {
  await withNotes(async ({ post, notes }) => {
    assert.equal(await post({ op: "add", kind: "remark", quote: "phrase", text: "Context." }), 200);
    const [remark] = await notes();
    assert.equal(await post({ op: "edit", noteId: remark.id, kind: "highlight", text: "Context." }), 200);
    assert.deepEqual(
      (await notes()).map((note) => [note.id, note.kind, note.text]),
      [[remark.id, "highlight", ""]]
    );
    // And back to a remark, the words are required again.
    assert.equal(await post({ op: "edit", noteId: remark.id, kind: "remark", text: "" }), 400);
  });
});
