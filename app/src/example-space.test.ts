import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { addExampleSpace, EXAMPLE_DIR, EXAMPLE_MARKER } from "./example-space.js";
import { makeGit } from "./git.js";
import { assertSpacesResolve, git, makeTempKb } from "./test-helpers.js";

const exampleSpaces = fs
  .readdirSync(EXAMPLE_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

/** installer/common.mjs, plain JS outside tsc's reach, loaded by URL. */
async function installerCommon() {
  const url = new URL("../installer/common.mjs", import.meta.url).href;
  return (await import(url)) as { requestExampleSpace(kbDir: string): void };
}

test("the example space's links, images, labels and notes all resolve", () => {
  assert.deepEqual(exampleSpaces, ["how-computers-work"]);
  assertSpacesResolve(EXAMPLE_DIR);
});

test("the example space lands once, as a git repo, in a KB the installer asks it for", async () => {
  const tmp = await makeTempKb();
  try {
    const { requestExampleSpace } = await installerCommon();
    requestExampleSpace(tmp.dir);
    assert.ok(fs.existsSync(path.join(tmp.dir, EXAMPLE_MARKER)), "the installer and the server name the marker alike");

    assert.deepEqual(await addExampleSpace(tmp.dir, makeGit(tmp.dir)), exampleSpaces);
    assert.ok(!fs.existsSync(path.join(tmp.dir, EXAMPLE_MARKER)));
    for (const space of exampleSpaces) {
      const repo = path.join(tmp.dir, space);
      assert.equal(await git(repo, "rev-list", "--count", "HEAD"), "1");
      assert.equal(await git(repo, "status", "--porcelain"), "");
    }

    // Deleted, it stays deleted: the server starts again with no marker.
    fs.rmSync(path.join(tmp.dir, exampleSpaces[0]), { recursive: true });
    assert.equal(await addExampleSpace(tmp.dir, makeGit(tmp.dir)), null);
    assert.ok(!fs.existsSync(path.join(tmp.dir, exampleSpaces[0])));
  } finally {
    await tmp.cleanup();
  }
});

test("the example space never replaces a space of the same name", async () => {
  const tmp = await makeTempKb();
  try {
    const own = path.join(tmp.dir, exampleSpaces[0], "index.md");
    fs.mkdirSync(path.dirname(own), { recursive: true });
    fs.writeFileSync(own, "---\ntitle: Mine\n---\n");
    (await installerCommon()).requestExampleSpace(tmp.dir);

    assert.deepEqual(await addExampleSpace(tmp.dir, makeGit(tmp.dir)), []);
    assert.equal(fs.readFileSync(own, "utf8"), "---\ntitle: Mine\n---\n");
    assert.deepEqual(fs.readdirSync(path.dirname(own)), ["index.md"]);
    assert.ok(!fs.existsSync(path.join(tmp.dir, EXAMPLE_MARKER)));
  } finally {
    await tmp.cleanup();
  }
});
