/**
 * The example space a new install starts with, so the first window shows what
 * crescent is for rather than an empty sidebar. It ships in example/, beside
 * public/, in a checkout and in a release alike.
 *
 * The installer asks for it by leaving a marker in a knowledge base it has just
 * made (requestExampleSpace in installer/common.mjs), and the server adds it as
 * it starts. So it lands once, in that KB alone: a KB someone already had, or
 * one they have emptied since, never gets it back.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Git } from "./git.js";

/** The example space as it ships: <app>/example, from src/ or a release's server/. */
export const EXAMPLE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "example");

/**
 * The marker the installer leaves, relative to the KB. It sits under `.kb25/`,
 * where the viewer keeps its own state and which it never shows. Its name is
 * the installer's too (installer/common.mjs), and the two must agree.
 */
export const EXAMPLE_MARKER = path.join(".kb25", "add-example");

/**
 * Add the example space to kbDir when the installer asked for it there.
 * The marker goes first, so a failure part way is never tried again over what
 * it left. Returns the spaces it added, or null when nobody asked.
 */
export async function addExampleSpace(
  kbDir: string,
  git: Pick<Git, "initSpaceRepo" | "commitFiles">
): Promise<string[] | null> {
  const marker = path.join(kbDir, EXAMPLE_MARKER);
  if (!fs.existsSync(marker)) return null;
  fs.rmSync(marker, { force: true });
  return copySpaces(EXAMPLE_DIR, kbDir, git, (space) => `Add the example ${space} space`);
}

/**
 * Copy each space in fromDir into kbDir as its own git repo with one commit,
 * as the viewer makes a space. A space kbDir has already is left as it is.
 * Returns the spaces it added.
 */
export async function copySpaces(
  fromDir: string,
  kbDir: string,
  git: Pick<Git, "initSpaceRepo" | "commitFiles">,
  message: (space: string) => string
): Promise<string[]> {
  const added: string[] = [];
  const spaces = fs
    .readdirSync(fromDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !/^[._]/.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  for (const space of spaces) {
    const dir = path.join(kbDir, space);
    if (taken(dir)) continue;
    fs.cpSync(path.join(fromDir, space), dir, {
      recursive: true,
      filter: (source) => path.basename(source) !== ".DS_Store",
    });
    const files = filesUnder(dir); // before git init adds .git
    await git.initSpaceRepo(space);
    await git.commitFiles(files, message(space));
    added.push(space);
  }
  return added;
}

/** Whether anything is at file, a symbolic link included, which is never followed. */
function taken(file: string): boolean {
  try {
    fs.lstatSync(file);
    return true;
  } catch {
    return false;
  }
}

/** Every file under dir, at any depth. */
function filesUnder(dir: string): string[] {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}
