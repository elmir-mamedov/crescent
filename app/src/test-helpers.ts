import assert from "node:assert/strict";
import { promises as fs, existsSync, readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { parsePage } from "./frontmatter.js";
import { extractSections } from "./markdown.js";
import { parseNotes } from "./notes.js";

const execFileAsync = promisify(execFile);

// Deterministic git identity so commits in throwaway repos succeed without
// depending on (or mutating) the developer's global git config.
process.env.GIT_AUTHOR_NAME ||= "KB25 Test";
process.env.GIT_AUTHOR_EMAIL ||= "test@kb25.local";
process.env.GIT_COMMITTER_NAME ||= "KB25 Test";
process.env.GIT_COMMITTER_EMAIL ||= "test@kb25.local";

export interface TempKb {
  /** Absolute path to a throwaway KB root (the parent of the space folders). */
  dir: string;
  /** Remove the temp tree. Call from a test's `after`/`finally`. */
  cleanup: () => Promise<void>;
}

/** Create an isolated, empty KB directory for a single test. */
export async function makeTempKb(): Promise<TempKb> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "kb25-test-"));
  return {
    dir,
    cleanup: () => fs.rm(dir, { recursive: true, force: true }),
  };
}

/** Run a git command in `repoRoot` and return trimmed stdout. */
export async function git(repoRoot: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd: repoRoot });
  return stdout.trim();
}

/** True when `dir` is the working tree of a git repo (has a `.git` entry). */
export async function isGitRepo(dir: string): Promise<boolean> {
  try {
    await fs.access(path.join(dir, ".git"));
    return true;
  } catch {
    return false;
  }
}

/** True when a filesystem path exists. */
export async function pathExists(p: string): Promise<boolean> {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

/**
 * Make a symbolic link at `linkPath` pointing at `target`, or return false
 * where the system refuses: Windows without Developer Mode allows no file
 * links. A folder link is a junction there, which needs no privilege.
 */
export async function trySymlink(target: string, linkPath: string, kind: "file" | "dir"): Promise<boolean> {
  const type = kind === "dir" && process.platform === "win32" ? "junction" : kind;
  try {
    await fs.symlink(target, linkPath, type);
    return true;
  } catch (err) {
    if (process.platform === "win32" && (err as NodeJS.ErrnoException).code === "EPERM") return false;
    throw err;
  }
}

/**
 * Assert that the spaces in dir, which crescent ships (the sample KB in
 * dev/seed/, the example space), hold together: every page has an id of its
 * own, and every link, section anchor, image, label and note in them resolves.
 */
export function assertSpacesResolve(dir: string): void {
  const pages = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .flatMap((space) =>
      readdirSync(path.join(dir, space), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
        .map((entry) => {
          const file = path.join(entry.parentPath, entry.name);
          return { space, file, ...parsePage(readFileSync(file, "utf8"), file) };
        })
    );
  const byId = new Map<string, (typeof pages)[number]>();
  for (const page of pages) {
    assert.ok(page.data.id, `${page.file} has no id`);
    assert.ok(!byId.has(page.data.id!), `${page.file} reuses the id ${page.data.id}`);
    byId.set(page.data.id!, page);
  }

  let links = 0;
  let notes = 0;
  for (const page of pages) {
    for (const [, id, anchor] of page.body.matchAll(/\[\[id:([a-z0-9]+)(?:#([^\]|]+))?(?:\|[^\]]*)?\]\]/g)) {
      links++;
      const target = byId.get(id);
      assert.ok(target, `${page.file} links to a missing page ${id}`);
      if (anchor) {
        const anchors = extractSections(target.body).map((section) => section.anchor);
        assert.ok(anchors.includes(anchor), `${page.file} links to a missing section ${id}#${anchor}`);
      }
    }
    for (const [, asset] of page.body.matchAll(/\]\((_assets\/[^\s)]+)/g)) {
      assert.ok(existsSync(path.join(dir, page.space, asset)), `${page.file} shows a missing ${asset}`);
    }
    const palette = existsSync(path.join(dir, page.space, "_labels.json"))
      ? JSON.parse(readFileSync(path.join(dir, page.space, "_labels.json"), "utf8")).labels.map(
          (label: { name: string }) => label.name
        )
      : [];
    for (const label of page.data.labels ?? []) {
      assert.ok(palette.includes(label), `${page.file} has the label ${label}, which ${page.space} has no colour for`);
    }
    for (const note of parseNotes(page.body)) {
      notes++;
      assert.ok(!note.id.startsWith("@"), `a note in ${page.file} has no id`);
      const below = page.body.slice(page.body.indexOf(`id=${note.id}`)).replace(/\s+/g, " ");
      assert.ok(note.quote && below.includes(note.quote), `a note in ${page.file} quotes text that isn't on the page`);
    }
  }
  assert.ok(links > 0 && notes > 0, "found no links or notes to check");
}
