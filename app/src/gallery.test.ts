import { test } from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { Content } from "./content.js";
import {
  GALLERY_BODY_LIMIT,
  deleteImage,
  imageFileName,
  isImageName,
  listImages,
  makeRecentDeletions,
  pagesLinkingTo,
  pagesLinkingToEach,
  readImageFile,
  saveImage,
  uploadRefusal,
} from "./gallery.js";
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

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test("isImageName: raster formats and SVG, in any case; nothing else", () => {
  for (const name of ["a.png", "B.JPG", "c.jpeg", "d.gif", "e.webp", "f.avif", "g.svg"]) {
    assert.equal(isImageName(name), true, name);
  }
  for (const name of ["spec.pdf", "clip.mp4", "notes.txt", "photo.heic", "png", ".gitkeep"]) {
    assert.equal(isImageName(name), false, name);
  }
});

test("imageFileName: lowercase and hyphenated, so it links from Markdown as is", () => {
  assert.equal(imageFileName("Screenshot 2026-10-30 at 21.12.53.PNG", "image/png"), "screenshot-2026-10-30-at-21-12-53.png");
  assert.equal(imageFileName("Diagram (final) [v2].svg", "image/svg+xml"), "diagram-final-v2.svg");
  assert.equal(imageFileName("photo.jpeg", "image/jpeg"), "photo.jpeg");
});

test("imageFileName: an accent keeps its letter", () => {
  assert.equal(imageFileName("Obrázek č. 1.png", "image/png"), "obrazek-c-1.png");
});

test("imageFileName: a name with no letters left is called image", () => {
  assert.equal(imageFileName("截图.png", "image/png"), "image.png");
  assert.equal(imageFileName("!!!.png", "image/png"), "image.png");
});

test("imageFileName: a folder in the name is dropped, never followed", () => {
  assert.equal(imageFileName("../../etc/x.png", "image/png"), "x.png");
  assert.equal(imageFileName("..\\..\\x.png", "image/png"), "x.png");
});

test("imageFileName: no image extension falls back to the file's type", () => {
  assert.equal(imageFileName("pasted", "image/png"), "pasted.png");
  assert.equal(imageFileName("camera", "image/jpeg"), "camera.jpg");
});

test("imageFileName: neither an image extension nor an image type is refused", () => {
  assert.equal(imageFileName("notes.txt", "text/plain"), null);
  assert.equal(imageFileName("page.html", "text/html"), null);
  assert.equal(imageFileName("photo.heic", "image/heic"), null);
});

test("uploadRefusal: names what cannot go in, before anything is written", () => {
  assert.equal(uploadRefusal([]), "Choose an image to upload.");
  assert.match(
    uploadRefusal([
      { name: "a.png", type: "image/png", size: 10 },
      { name: "notes.txt", type: "text/plain", size: 10 },
    ]) ?? "",
    /notes\.txt is not one/
  );
  assert.equal(uploadRefusal([{ name: "a.png", type: "image/png", size: 0 }]), "a.png is empty.");
  assert.equal(uploadRefusal([{ name: "a.png", type: "image/png", size: 10 }]), null);
});

test("listImages: every image in _assets, subfolders included, newest first", async () => {
  await withSpace(async ({ content, assets }) => {
    await fs.mkdir(path.join(assets, "diagrams"), { recursive: true });
    await fs.writeFile(path.join(assets, "old.png"), PNG);
    await fs.writeFile(path.join(assets, "diagrams", "flow.svg"), "<svg/>");
    await fs.writeFile(path.join(assets, "spec.pdf"), "%PDF");
    await fs.writeFile(path.join(assets, ".hidden.png"), PNG);
    const past = new Date(Date.now() - 60_000);
    await fs.utimes(path.join(assets, "old.png"), past, past);

    const images = await listImages(content, "docs");
    assert.deepEqual(
      images.map((image) => image.path),
      ["diagrams/flow.svg", "old.png"]
    );
    assert.equal(images[1].size, PNG.length);
  });
});

test("listImages: a space without _assets, or no space at all, has none", async () => {
  await withSpace(async ({ content, assets }) => {
    await fs.rm(assets, { recursive: true });
    assert.deepEqual(await listImages(content, "docs"), []);
    assert.deepEqual(await listImages(content, "missing"), []);
    assert.deepEqual(await listImages(content, "../docs"), []);
  });
});

test("listImages: follows no symbolic link, to a file or a folder", async (t) => {
  await withSpace(async ({ kb, content, assets }) => {
    const outside = path.join(kb.dir, "..", `${path.basename(kb.dir)}-outside`);
    await fs.mkdir(outside, { recursive: true });
    try {
      await fs.writeFile(path.join(outside, "secret.png"), PNG);
      const linked =
        (await trySymlink(path.join(outside, "secret.png"), path.join(assets, "secret.png"), "file")) &&
        (await trySymlink(outside, path.join(assets, "linked"), "dir"));
      if (!linked) return t.skip("this system makes no file links");
      assert.deepEqual(await listImages(content, "docs"), []);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });
});

test("listImages: an _assets that is itself a link is not read", async (t) => {
  await withSpace(async ({ kb, content, assets }) => {
    const outside = path.join(kb.dir, "..", `${path.basename(kb.dir)}-outside`);
    await fs.mkdir(outside, { recursive: true });
    try {
      await fs.writeFile(path.join(outside, "secret.png"), PNG);
      await fs.rm(assets, { recursive: true });
      if (!(await trySymlink(outside, assets, "dir"))) return t.skip("this system makes no folder links");
      assert.deepEqual(await listImages(content, "docs"), []);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });
});

test("saveImage: writes the upload into _assets under its clean name", async () => {
  await withSpace(async ({ content, assets }) => {
    const saved = await saveImage(content, "docs", { name: "My Photo.PNG", type: "image/png" }, PNG);
    assert.equal(saved.path, "my-photo.png");
    assert.equal(saved.fsPath, path.join(assets, "my-photo.png"));
    assert.deepEqual(new Uint8Array(await fs.readFile(saved.fsPath)), PNG);
  });
});

test("saveImage: never replaces an image already there", async () => {
  await withSpace(async ({ content, assets }) => {
    await fs.writeFile(path.join(assets, "photo.png"), "original");
    const second = await saveImage(content, "docs", { name: "photo.png", type: "image/png" }, PNG);
    const third = await saveImage(content, "docs", { name: "photo.png", type: "image/png" }, PNG);
    assert.equal(second.path, "photo-2.png");
    assert.equal(third.path, "photo-3.png");
    assert.equal(await fs.readFile(path.join(assets, "photo.png"), "utf8"), "original");
  });
});

test("saveImage: makes _assets when the space has none", async () => {
  await withSpace(async ({ content, assets }) => {
    await fs.rm(assets, { recursive: true });
    const saved = await saveImage(content, "docs", { name: "a.png", type: "image/png" }, PNG);
    assert.equal(saved.fsPath, path.join(assets, "a.png"));
  });
});

test("saveImage: refuses a space that does not exist, and a file that is not an image", async () => {
  await withSpace(async ({ kb, content }) => {
    await assert.rejects(
      saveImage(content, "missing", { name: "a.png", type: "image/png" }, PNG),
      /no space named "missing"/
    );
    await assert.rejects(saveImage(content, "docs", { name: "x.html", type: "text/html" }, PNG), /not an image/);
    await assert.rejects(fs.access(path.join(kb.dir, "missing")));
  });
});

test("saveImage: writes nothing through an _assets that is a link", async (t) => {
  await withSpace(async ({ kb, content, assets }) => {
    const outside = path.join(kb.dir, "..", `${path.basename(kb.dir)}-outside`);
    await fs.mkdir(outside, { recursive: true });
    try {
      await fs.rm(assets, { recursive: true });
      if (!(await trySymlink(outside, assets, "dir"))) return t.skip("this system makes no folder links");
      await assert.rejects(saveImage(content, "docs", { name: "a.png", type: "image/png" }, PNG), /not a folder/);
      assert.deepEqual(await fs.readdir(outside), []);
    } finally {
      await fs.rm(outside, { recursive: true, force: true });
    }
  });
});

test("saveImage: a link where the name would go is passed over, not written through", async (t) => {
  await withSpace(async ({ kb, content, assets }) => {
    const outside = path.join(kb.dir, "..", `${path.basename(kb.dir)}-outside.png`);
    await fs.writeFile(outside, "untouched");
    try {
      if (!(await trySymlink(outside, path.join(assets, "a.png"), "file"))) return t.skip("this system makes no file links");
      const saved = await saveImage(content, "docs", { name: "a.png", type: "image/png" }, PNG);
      assert.equal(saved.path, "a-2.png");
      assert.equal(await fs.readFile(outside, "utf8"), "untouched");
    } finally {
      await fs.rm(outside, { force: true });
    }
  });
});

test("readImageFile: reads an image on disk under its own name, ready to save", async () => {
  await withSpace(async ({ kb, content }) => {
    const source = path.join(kb.dir, "Box Area 308K.png");
    await fs.writeFile(source, PNG);
    const file = await readImageFile(source);
    assert.equal(file.name, "Box Area 308K.png");
    assert.deepEqual(new Uint8Array(await file.arrayBuffer()), PNG);
    const saved = await saveImage(content, "docs", file, new Uint8Array(await file.arrayBuffer()));
    assert.equal(saved.path, "box-area-308k.png");
  });
});

test("readImageFile: refuses a relative path, a missing file, a folder, a non-image and an empty file", async () => {
  await withSpace(async ({ kb }) => {
    await assert.rejects(readImageFile("analysis/plot.png"), /not an absolute path/);
    await assert.rejects(readImageFile(path.join(kb.dir, "missing.png")), /no file at/);
    await assert.rejects(readImageFile(path.join(kb.dir, "missing", "deeper.png")), /no file at/);
    await fs.mkdir(path.join(kb.dir, "folder.png"));
    await assert.rejects(readImageFile(path.join(kb.dir, "folder.png")), /not a plain file/);
    await fs.writeFile(path.join(kb.dir, "notes.txt"), "text");
    await assert.rejects(readImageFile(path.join(kb.dir, "notes.txt")), /notes\.txt is not one/);
    await fs.writeFile(path.join(kb.dir, "empty.png"), "");
    await assert.rejects(readImageFile(path.join(kb.dir, "empty.png")), /empty\.png is empty/);
  });
});

test("readImageFile: refuses an image bigger than a whole upload may be, without reading it", async () => {
  await withSpace(async ({ kb }) => {
    const source = path.join(kb.dir, "huge.png");
    // Truncating up makes a sparse file: its size, with nothing written.
    await fs.writeFile(source, "");
    await fs.truncate(source, GALLERY_BODY_LIMIT + 1);
    await assert.rejects(readImageFile(source), /huge\.png is over 50 MB/);
  });
});

test("readImageFile: refuses a symbolic link, even to an image", async (t) => {
  await withSpace(async ({ kb }) => {
    const target = path.join(kb.dir, "real.png");
    await fs.writeFile(target, PNG);
    const link = path.join(kb.dir, "link.png");
    if (!(await trySymlink(target, link, "file"))) return t.skip("this system makes no file links");
    await assert.rejects(readImageFile(link), /not a plain file/);
  });
});

/** The slugs of the pages linking to `docs/_assets/<rel>`, in order. */
async function linking(content: Content, rel: string): Promise<string[]> {
  return (await pagesLinkingTo(content, "docs", rel)).map((page) => page.slug).sort();
}

test("pagesLinkingTo: every way a page links to the image, archived pages included", async () => {
  await withSpace(async ({ content }) => {
    await content.createSpace("Other");
    const forms: Record<string, string> = {
      Inline: "![Plot](_assets/plot.png)",
      Sized: "![Plot](_assets/PLOT.png =600x)",
      Reference: "![Plot][p]\n\n[p]: _assets/plot.png",
      Download: "[the plot](_assets/plot.png).",
      Absolute: "![Plot](/docs/_assets/plot.png)",
    };
    for (const [title, body] of Object.entries(forms)) await content.createPage("docs", title, body);
    await content.createPage("other", "Elsewhere", "![Plot](/docs/_assets/plot.png)");
    await content.createPage("docs", "Shelved", "![Plot](_assets/plot.png)");
    await content.updateArchive("docs/shelved", true);
    assert.deepEqual(await linking(content, "plot.png"), [
      "docs/absolute",
      "docs/download",
      "docs/inline",
      "docs/reference",
      "docs/shelved",
      "docs/sized",
      "other/elsewhere",
    ]);
  });
});

test("pagesLinkingTo: other files and other spaces' images do not count", async () => {
  await withSpace(async ({ content }) => {
    await content.createSpace("Other");
    await content.createPage("docs", "Near", "![](_assets/plot-2.png) ![](_assets/plot.png.bak) ![](my_assets/plot.png) ![](_assets/old/plot.png)");
    await content.createPage("other", "Own", "![Its own plot](_assets/plot.png) ![](/other/_assets/plot.png)");
    assert.deepEqual(await linking(content, "plot.png"), []);
  });
});

test("pagesLinkingTo: a name with spaces counts written plain or URL-encoded", async () => {
  await withSpace(async ({ content }) => {
    await content.createPage("docs", "Plain", "![](<_assets/my plot.png>)");
    await content.createPage("docs", "Encoded", "![](_assets/my%20plot.png)");
    assert.deepEqual(await linking(content, "my plot.png"), ["docs/encoded", "docs/plain"]);
  });
});

test("pagesLinkingToEach: the pages each image is on, and none for an image no page shows", async () => {
  await withSpace(async ({ content }) => {
    await content.createSpace("Other");
    await content.createPage("docs", "Results", "![Plot](_assets/plot.png) ![](_assets/diagrams/flow.png)");
    await content.createPage("docs", "Method", "![](_assets/diagrams/flow.png)");
    await content.createPage("other", "Elsewhere", "![Plot](/docs/_assets/plot.png) ![](_assets/unused.png)");
    const pages = await pagesLinkingToEach(content, "docs", ["plot.png", "diagrams/flow.png", "unused.png"]);
    const slugs = (rel: string) => (pages.get(rel) ?? []).map((page) => page.slug).sort();
    assert.deepEqual(slugs("plot.png"), ["docs/results", "other/elsewhere"]);
    assert.deepEqual(slugs("diagrams/flow.png"), ["docs/method", "docs/results"]);
    assert.deepEqual(pages.get("unused.png"), []);
    assert.deepEqual(pages.get("diagrams/flow.png")?.find((page) => page.slug === "docs/method"), {
      slug: "docs/method",
      title: "Method",
    });
  });
});

test("deleteImage: deletes an image no page links to", async () => {
  await withSpace(async ({ content, assets }) => {
    await saveImage(content, "docs", { name: "plot.png", type: "image/png" }, PNG);
    const deleted = await deleteImage(content, "docs", "plot.png");
    assert.deepEqual(deleted && { path: deleted.path, linkedFrom: deleted.linkedFrom }, { path: "plot.png", linkedFrom: [] });
    await assert.rejects(fs.access(path.join(assets, "plot.png")));
  });
});

test("deleteImage: keeps an image a page still links to, and names the page", async () => {
  await withSpace(async ({ content, assets }) => {
    await saveImage(content, "docs", { name: "plot.png", type: "image/png" }, PNG);
    await content.createPage("docs", "Results", "![Plot](_assets/plot.png)");
    const kept = await deleteImage(content, "docs", "plot.png");
    assert.deepEqual(kept?.linkedFrom, [{ slug: "docs/results", title: "Results" }]);
    await fs.access(path.join(assets, "plot.png"));
  });
});

test("deleteImage: null for no such image; refuses a file that is not an image", async () => {
  await withSpace(async ({ content, assets }) => {
    assert.equal(await deleteImage(content, "docs", "missing.png"), null);
    assert.equal(await deleteImage(content, "docs", "../index.md"), null);
    await fs.mkdir(assets, { recursive: true });
    await fs.writeFile(path.join(assets, "budget.pdf"), "%PDF");
    await assert.rejects(deleteImage(content, "docs", "budget.pdf"), /not an image/);
    await fs.access(path.join(assets, "budget.pdf"));
  });
});

test("deleteImage: a link in _assets is neither deleted nor followed", async (t) => {
  await withSpace(async ({ kb, content, assets }) => {
    const outside = path.join(kb.dir, "..", `${path.basename(kb.dir)}-outside.png`);
    await fs.writeFile(outside, PNG);
    try {
      await fs.mkdir(assets, { recursive: true });
      if (!(await trySymlink(outside, path.join(assets, "a.png"), "file"))) return t.skip("this system makes no file links");
      assert.equal(await deleteImage(content, "docs", "a.png"), null);
      await fs.access(outside);
      await fs.lstat(path.join(assets, "a.png"));
    } finally {
      await fs.rm(outside, { force: true });
    }
  });
});

test("makeRecentDeletions: claims only a deletion it recorded, in that space, once", () => {
  const deletions = makeRecentDeletions();
  deletions.record("docs", "plot.png");
  assert.equal(deletions.claim("docs", "never-there.png"), false);
  assert.equal(deletions.claim("other", "plot.png"), false);
  assert.equal(deletions.claim("docs", "plot.png"), true);
  assert.equal(deletions.claim("docs", "plot.png"), false);
});

test("makeRecentDeletions: forgets a deletion left unclaimed past its time", () => {
  let now = 1_000;
  const deletions = makeRecentDeletions(60_000, () => now);
  deletions.record("docs", "old.png");
  deletions.record("docs", "new.png");
  now += 59_999;
  assert.equal(deletions.claim("docs", "new.png"), true);
  now += 1;
  assert.equal(deletions.claim("docs", "old.png"), false);
});
