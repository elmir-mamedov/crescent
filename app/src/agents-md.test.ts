import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import yaml from "js-yaml";

// The guidance agents work in this repository by: AGENTS.md, which every
// session loads whole, and what it points to, which loads only when it applies
// (feedback #111).
const root = path.resolve(import.meta.dirname, "..", "..");
const agentsMd = fs.readFileSync(path.join(root, "AGENTS.md"), "utf8");

test("AGENTS.md stays small enough for Claude Code and Codex to read whole", () => {
  // Codex reads only the first 32 KiB of the AGENTS.md files on its way to the
  // folder it starts in, and Claude Code follows a long CLAUDE.md less well;
  // AGENTS.md once passed 37 KB, and Codex never read its security rules.
  // This leaves room under Codex's limit for a folder's AGENTS.md and the
  // person's own.
  const LIMIT = 20 * 1024;
  const size = Buffer.byteLength(agentsMd);
  assert.ok(
    size <= LIMIT,
    `AGENTS.md is ${size} bytes, over its ${LIMIT}. Put what not every task needs in a skill, ` +
      "a folder's AGENTS.md, a module's header or docs/, and point to it from AGENTS.md."
  );
});

test("every skill names itself, says when it applies, and is named in AGENTS.md", () => {
  const skillsDir = path.join(root, ".agents", "skills");
  const skills = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  assert.ok(skills.length > 0, "no skills in .agents/skills");
  for (const { name: dir } of skills) {
    const text = fs.readFileSync(path.join(skillsDir, dir, "SKILL.md"), "utf8");
    const header = /^---\n([\s\S]*?)\n---\n/.exec(text.replace(/\r\n/g, "\n"));
    assert.ok(header, `${dir}/SKILL.md has no frontmatter`);
    const meta = yaml.load(header[1]) as { name?: unknown; description?: unknown };
    // The Agent Skills format, which Codex and Claude Code both read.
    assert.equal(meta.name, dir, `${dir}/SKILL.md names another skill`);
    assert.match(dir, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${dir} is not a skill name`);
    assert.ok(dir.length <= 64, `${dir} is longer than a skill name may be`);
    assert.equal(typeof meta.description, "string", `${dir}/SKILL.md has no description`);
    const description = meta.description as string;
    assert.ok(description.length > 0 && description.length <= 1024, `${dir}'s description is empty or too long`);
    assert.ok(agentsMd.includes(`\`${dir}\``), `AGENTS.md does not name the ${dir} skill`);
  }
});

test("every folder's AGENTS.md is imported by a CLAUDE.md beside it and named in AGENTS.md", () => {
  const SKIP = new Set(["node_modules", "kb", "dist", "build"]);
  const guides: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && !entry.name.startsWith(".") && !SKIP.has(entry.name)) {
        walk(path.join(dir, entry.name));
      } else if (entry.isFile() && entry.name === "AGENTS.md" && dir !== root) {
        guides.push(dir);
      }
    }
  };
  walk(root);
  assert.ok(guides.length > 0, "no folder has an AGENTS.md");
  for (const dir of guides) {
    const where = path.relative(root, dir).split(path.sep).join("/");
    // Claude Code reads CLAUDE.md, not AGENTS.md: the one beside it pulls it in.
    const claudeMd = path.join(dir, "CLAUDE.md");
    assert.ok(fs.existsSync(claudeMd), `${where}/AGENTS.md has no CLAUDE.md beside it`);
    assert.match(fs.readFileSync(claudeMd, "utf8"), /^@AGENTS\.md$/m, `${where}/CLAUDE.md does not import AGENTS.md`);
    // Codex reads only the AGENTS.md files on its way to where it starts, so
    // the root has to send it to the others.
    assert.ok(agentsMd.includes(`${where}/AGENTS.md`), `AGENTS.md does not name ${where}/AGENTS.md`);
  }
});
