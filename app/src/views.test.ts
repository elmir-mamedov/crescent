import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allSpacesDashboardsLayout,
  archiveLayout,
  configureViews,
  dashboardLayout,
  dashboardsLayout,
  editLayout,
  galleryLayout,
  labelsDashboardLayout,
  labelsHref,
  layout,
  folderLayout,
  spacesLayout,
  updateGateLayout,
  DIAGRAM_MODEL,
  FIND_MODEL,
  findHash,
  TAB_MODEL,
  type AllSpacesDashboardsView,
  type ArchiveView,
  type DashboardView,
  type DashboardsView,
  type EditView,
  type GalleryView,
  type LabelsDashboardView,
  type PageView,
  type FolderView,
  type SpacesView,
  type UpdateGateView,
} from "./views.js";
import { MAX_ATTACHMENT_BYTES, MAX_DOCUMENT_BYTES, MAX_DOCUMENTS, MAX_IMAGES, MAX_VIEW_BYTES } from "./chat.js";
import type { PageNode } from "./content.js";
import type { IndexedNote } from "./note-index.js";
import type { Section } from "./markdown.js";
import { THEME_COLORS, accentOf } from "./views/theme.js";

/** A leaf-page tree node fixture (fills in the required flags). */
function node(overrides: Partial<PageNode> & Pick<PageNode, "slug" | "title">): PageNode {
  return {
    fsPath: `/kb/${overrides.slug}.md`,
    isSection: false,
    isFolder: false,
    archived: false,
    children: [],
    ...overrides,
  };
}

function pageView(overrides: Partial<PageView> = {}): PageView {
  return {
    siteTitle: "KB",
    spaces: [{ key: "kb25", title: "KB25", archived: false }],
    spaceKey: "kb25",
    tree: [],
    activeSlug: "kb25/notes",
    titles: new Map([["kb25/notes", "Notes"]]),
    title: "Notes",
    contentHtml: "<p>hi</p>",
    ...overrides,
  };
}

/** The headings the rail is built from, in document order. */
function sections(overrides: Section[] = []): Section[] {
  return overrides.length
    ? overrides
    : [
        { level: 2, text: "First", anchor: "first", line: 0 },
        { level: 3, text: "Detail", anchor: "detail", line: 4 },
        { level: 2, text: "Second", anchor: "second", line: 8 },
      ];
}

/** A task note as the dashboard receives it, already paired with its page. */
function note(overrides: Partial<IndexedNote> = {}): IndexedNote {
  return {
    id: "aaa11111",
    kind: "task",
    at: "2026-08-17T10:00:00Z",
    by: "elmir",
    quote: "the workers",
    text: "restart them",
    line: 4,
    page: { slug: "kb25/deploy", title: "Deploy", fsPath: "/kb/kb25/deploy.md" },
    ...overrides,
  };
}

function dashboardView(overrides: Partial<DashboardView> = {}): DashboardView {
  return {
    siteTitle: "KB",
    spaces: [{ key: "kb25", title: "KB25", archived: false }],
    spaceKey: "kb25",
    tree: [],
    titles: new Map([["kb25", "KB25"]]),
    spaceTitle: "KB25",
    groups: [
      {
        slug: "kb25/deploy",
        title: "Deploy",
        notes: [note(), note({ id: "bbb22222", line: 20, text: "and the queue" })],
      },
    ],
    summary: {
      total: 2,
      pages: 2,
      oldestAt: "2026-08-17T10:00:00Z",
      newestAt: "2026-08-17T11:00:00Z",
    },
    now: Date.parse("2026-08-17T12:00:00Z"),
    ...overrides,
  };
}

function galleryView(overrides: Partial<GalleryView> = {}): GalleryView {
  return {
    siteTitle: "KB",
    spaces: [{ key: "kb25", title: "KB25", archived: false }],
    spaceKey: "kb25",
    tree: [],
    titles: new Map([["kb25", "KB25"]]),
    spaceTitle: "KB25",
    images: [{ path: "shot.png", size: 1024, modified: 0 }],
    ...overrides,
  };
}

function dashboardsView(overrides: Partial<DashboardsView> = {}): DashboardsView {
  return {
    siteTitle: "KB",
    spaces: [{ key: "kb25", title: "KB25", archived: false }],
    spaceKey: "kb25",
    tree: [],
    titles: new Map([["kb25", "KB25"]]),
    spaceTitle: "KB25",
    overview: { pages: 12, diagrams: 3, images: 4, widgets: 2 },
    cards: [
      {
        href: "/_dashboard/tasks?space=kb25",
        title: "Open tasks",
        description: "Task notes left on pages.",
        value: "3",
        valueLabel: "open tasks",
      },
    ],
    ...overrides,
  };
}

function allSpacesView(overrides: Partial<AllSpacesDashboardsView> = {}): AllSpacesDashboardsView {
  const stats = (n: number) => ({
    pages: 10 * n,
    diagrams: n,
    images: 2 * n,
    widgets: n - 1,
    tasks: 3 * n,
    labelledPages: 4 * n,
    labels: n,
  });
  return {
    siteTitle: "KB",
    spaces: [
      { key: "kb25", title: "KB25", archived: false },
      { key: "physics", title: "Physics", icon: "⚛️", archived: false },
    ],
    spaceKey: "kb25",
    tree: [],
    titles: new Map([["kb25", "KB25"]]),
    spaceTitle: "KB25",
    rows: [
      { key: "kb25", title: "KB25", stats: stats(1) },
      { key: "physics", title: "Physics", icon: "⚛️", stats: stats(2) },
    ],
    ...overrides,
  };
}

function labelsView(overrides: Partial<LabelsDashboardView> = {}): LabelsDashboardView {
  return {
    siteTitle: "KB",
    spaces: [{ key: "kb25", title: "KB25", archived: false }],
    spaceKey: "kb25",
    tree: [],
    titles: new Map([
      ["kb25", "KB25"],
      ["kb25/ops", "Operations"],
    ]),
    spaceTitle: "KB25",
    labelSet: [
      { name: "Draft", color: "yellow" },
      { name: "Needs review", color: "orange" },
    ],
    known: [
      { name: "Draft", color: "yellow", defined: true, count: 2 },
      { name: "Needs review", color: "orange", defined: true, count: 0 },
      { name: "Legacy", color: "gray", defined: false, count: 1 },
    ],
    selected: ["draft"],
    query: "",
    results: [
      { slug: "kb25/ops/deploy", title: "Deploy", labels: ["Draft", "Legacy"], text: "How we ship." },
    ],
    ...overrides,
  };
}

test("issue #1: page view carries the edit link + Cmd/Ctrl+E shortcut", () => {
  const html = layout(pageView());
  assert.match(html, /href="\/_edit\/kb25\/notes" data-edit-link/);
  assert.match(html, /querySelector\("\[data-edit-link\]"\)/);
  assert.match(html, /key\.toLowerCase\(\) !== "e"/);
});

test("issue #1: Help dialog documents the edit shortcut", () => {
  const html = layout(pageView());
  assert.match(html, /Edit the page you are viewing/);
});

test("issue #1: non-editable views have no edit link for the shortcut to fire", () => {
  const html = layout(pageView({ canEdit: false, activeSlug: "", isArchiveView: true }));
  // No Edit anchor is rendered (the trailing `>` distinguishes the tag from the
  // script's `[data-edit-link]` selector, which is always present but inert).
  assert.doesNotMatch(html, /data-edit-link>/);
});

test("issue #7: a page with a formula links KaTeX's stylesheet in <head>", () => {
  const html = layout(pageView({ contentHtml: '<p><span class="katex">x</span></p>' }));
  const head = html.slice(0, html.indexOf("</head>"));
  assert.match(head, /<link rel="stylesheet" href="\/_vendor\/katex\/katex\.min\.css" \/>/);
});

test("issue #7: a page without a formula loads no KaTeX stylesheet", () => {
  const html = layout(pageView());
  assert.doesNotMatch(html, /_vendor\/katex/);
});

test("feedback #32: a page prints alone, in the light theme's colours", () => {
  const html = layout(pageView());
  const print = html.slice(html.indexOf("@media print{"));
  assert.notEqual(print, "");
  // Light whichever theme the page is read in: the dark choice is overridden.
  assert.match(print, /:root\[data-theme="dark"\][^{]*\{\s*color-scheme:light;\s*--bg:#fff;/);
  // Only the page itself: the sidebar, tabs, rail, corner and chat are all
  // children of <body> beside <main>.
  assert.match(print, /body > :not\(main\)\{display:none !important\}/);
  assert.match(print, /\.page-head \.actions/);
  // Labels, tags and the Updated line stay off the paper (feedback #59).
  assert.match(print, /\.page-head \.meta > \*\{display:none !important\}/);
  // A diagram still drawn for the dark theme is turned light on paper.
  assert.match(print, /pre\.mermaid\[data-drawn="dark"\] svg\{filter:invert\(1\) hue-rotate\(180deg\)\}/);
});

test("issue #3: the page header exposes a Download-as-Markdown link", () => {
  const html = layout(pageView());
  assert.match(html, /<a href="\/_download\/kb25\/notes" download>Markdown \(\.md \/ \.zip\)<\/a>/);
});

test("feedback #32: Download in the page header is a menu: the Markdown file or a PDF", () => {
  const html = layout(pageView());
  assert.match(
    html,
    /<details class="download-menu" data-download-menu>\s*<summary class="button secondary">Download<\/summary>\s*<div class="download-menu-pop">\s*<a href="\/_download\/kb25\/notes" download>Markdown \(\.md \/ \.zip\)<\/a>\s*<button type="button" data-download-pdf>PDF \(\.pdf\)<\/button>/
  );
});

test("feedback #81: Download offers the page and the pages under it as a website, unless archived", () => {
  assert.match(layout(pageView()), /<a href="\/_site\/kb25\/notes" download>Website \(\.zip\)<\/a>/);
  assert.doesNotMatch(layout(pageView({ isArchived: true })), /_site\//);
  const folder = folderLayout(folderView());
  assert.match(folder, /<a href="\/_site\/[^"]+" download>Website \(\.zip\)<\/a>/);
  assert.doesNotMatch(folder, /_download\/|<button[^>]*data-download-pdf/);
  assert.doesNotMatch(folderLayout(folderView({ isArchived: true })), /_site\//);
  // Under an archived page or folder, the live tree the website comes from leaves it out.
  assert.doesNotMatch(layout(pageView({ underArchived: true })), /_site\//);
  assert.match(layout(pageView({ underArchived: true })), /_download\/kb25\/notes/);
  assert.doesNotMatch(folderLayout(folderView({ underArchived: true })), /<details class="download-menu"/);
});

test("feedback #81: a folder's Download menu closes on a pick, a click outside it, and Escape", () => {
  const html = folderLayout(folderView());
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes("[data-download-menu]"));
  assert.ok(script, "the folder carries the menu's script");
  type Handler = (event: { target?: unknown; key?: string; stopPropagation?: () => void }) => void;
  const on = (handlers: Map<string, Handler>) => (type: string, fn: Handler) => handlers.set(type, fn);
  const linkHandlers = new Map<string, Handler>();
  const menuHandlers = new Map<string, Handler>();
  const docHandlers = new Map<string, Handler>();
  const inside = {};
  const menu = {
    open: true,
    querySelector: (selector: string) => (selector === "summary" ? { focus: () => {} } : null),
    querySelectorAll: (selector: string) => (selector === "a" ? [{ addEventListener: on(linkHandlers) }] : []),
    addEventListener: on(menuHandlers),
    contains: (target: unknown) => target === inside,
  };
  const doc = {
    querySelector: (selector: string) => (selector === "[data-download-menu]" ? menu : null),
    addEventListener: on(docHandlers),
  };
  new Function("window", "document", script)({}, doc);
  docHandlers.get("click")!({ target: inside });
  assert.equal(menu.open, true, "a click inside leaves it open");
  docHandlers.get("click")!({ target: {} });
  assert.equal(menu.open, false);
  menu.open = true;
  menuHandlers.get("keydown")!({ key: "Escape", stopPropagation: () => {} });
  assert.equal(menu.open, false);
  menu.open = true;
  linkHandlers.get("click")!({});
  assert.equal(menu.open, false);
});

/** A link as PRINT_SCRIPT sees one: its attributes. */
class FakeLink {
  private readonly attrs: Map<string, string>;
  constructor(href: string) {
    this.attrs = new Map([["href", href]]);
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }
}

type PrintWindow = {
  kb25Print: (what: string) => Promise<void>;
  kb25PrintDone: () => void;
  [key: string]: unknown;
};

/**
 * Runs PRINT_SCRIPT on the page kb25/notes holding links to `hrefs`: in
 * crescent's macOS window, which takes the print over, when `shell` is set,
 * and otherwise in a browser whose print() is `print`.
 */
function printRig(
  hrefs: string[],
  options: { shell?: boolean; print?: (fire: (type: string) => void) => void } = {}
) {
  const html = layout(pageView());
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes("kb25Print"));
  assert.ok(script, "the page carries the print script");
  const links = hrefs.map((href) => new FakeLink(href));
  const main = {
    querySelector: (selector: string) => (selector === ".page-head h1" ? { textContent: " Notes " } : null),
    querySelectorAll: (selector: string) =>
      selector === "a[href]" ? links.filter((link) => link.getAttribute("href") !== null) : [],
  };
  const doc = {
    title: "Notes · KB",
    querySelector: (selector: string) => (selector === "main.content" ? main : null),
  };
  type Listener = { type: string; fn: () => void; once: boolean };
  const listeners: Listener[] = [];
  const fire = (type: string) => {
    for (const listener of [...listeners]) {
      if (listener.type !== type) continue;
      if (listener.once) listeners.splice(listeners.indexOf(listener), 1);
      listener.fn();
    }
  };
  const posted: unknown[] = [];
  const win = { print: () => options.print?.(fire) } as unknown as PrintWindow;
  if (options.shell) {
    win.webkit = { messageHandlers: { kb25Print: { postMessage: (message: unknown) => posted.push(message) } } };
  }
  new Function("window", "document", "location", "addEventListener", "removeEventListener", script)(
    win,
    doc,
    new URL("http://localhost:4000/kb25/notes"),
    (type: string, fn: () => void, opts?: { once?: boolean }) => listeners.push({ type, fn, once: !!opts?.once }),
    (type: string, fn: () => void) => {
      const at = listeners.findIndex((listener) => listener.type === type && listener.fn === fn);
      if (at >= 0) listeners.splice(at, 1);
    }
  );
  return { win, doc, posted, fire, hrefs: () => links.map((link) => link.getAttribute("href")) };
}

test("feedback #32: a PDF keeps only the links that still lead somewhere from a file", async () => {
  const hrefs = [
    "/kb25/other",
    "/id:abc123#part",
    "sibling-page",
    "/kb25/_assets/plot.png",
    "/kb25/notes",
    "https://example.com/",
    "mailto:someone@example.com",
    "#usage",
    "/kb25/notes#usage",
  ];
  const rig = printRig(hrefs, { shell: true });
  await rig.win.kb25Print("pdf");
  // The macOS window is handed the print, under the page's own title.
  assert.deepEqual(rig.posted, [{ what: "pdf", name: "Notes" }]);
  // Other pages of the KB, and its files, become plain text; a link out of the
  // KB, and one to a section of this page, which a PDF can follow, are kept.
  assert.deepEqual(rig.hrefs(), [
    null,
    null,
    null,
    null,
    null,
    "https://example.com/",
    "mailto:someone@example.com",
    "#usage",
    "/kb25/notes#usage",
  ]);
  // The window says when the print is over, and every link comes back.
  rig.win.kb25PrintDone();
  assert.deepEqual(rig.hrefs(), hrefs);
});

test("feedback #32: a browser prints the PDF under the page's title, then puts the page back", async () => {
  let during: { title: string; hrefs: (string | null)[] } | undefined;
  const rig = printRig(["/kb25/other", "https://example.com/"], {
    print: (fire) => {
      fire("beforeprint");
      during = { title: rig.doc.title, hrefs: rig.hrefs() };
      fire("afterprint");
    },
  });
  await rig.win.kb25Print("pdf");
  // A browser's dialog names the PDF after the title, so it is the page's alone.
  assert.deepEqual(during, { title: "Notes", hrefs: [null, "https://example.com/"] });
  assert.equal(rig.doc.title, "Notes · KB");
  assert.deepEqual(rig.hrefs(), ["/kb25/other", "https://example.com/"]);
});

test("feedback #32: a diagram drawn dark is drawn light for print, into a copy beside it", () => {
  const html = layout(pageView({ contentHtml: '<pre class="mermaid">graph TD; A-->B</pre>' }));
  assert.match(html, /window\.__drawMermaidForPrint = async/);
  assert.match(html, /if \(n\.dataset\.drawn !== "dark"\) continue;/);
  // On paper the copy stands in for the diagram; on screen it never shows.
  assert.match(html, /\.prose pre\.mermaid\[data-print-copy\]\{display:none\}/);
  assert.match(html, /\.mermaid-print\{display:none\}/);
});

test("feedback #32: a print that never starts, or one the browser starts itself, leaves the links", async () => {
  // A window that cannot print says nothing at all.
  const rig = printRig(["/kb25/other"], { print: () => {} });
  await rig.win.kb25Print("pdf");
  assert.deepEqual(rig.hrefs(), ["/kb25/other"]);
  // The browser's own Print takes the links out for as long as it prints.
  rig.fire("beforeprint");
  assert.deepEqual(rig.hrefs(), [null]);
  rig.fire("afterprint");
  assert.deepEqual(rig.hrefs(), ["/kb25/other"]);
});

test("issue #3: the sidebar ⋯ menu exposes a Download link", () => {
  const html = layout(
    pageView({ tree: [node({ slug: "kb25/guide", title: "Guide" })] })
  );
  assert.match(html, /href="\/_download\/kb25\/guide" download>Download<\/a>/);
});

test("issue #3: non-editable / rootless views omit the Download button", () => {
  const html = layout(pageView({ canEdit: false, activeSlug: "", isArchiveView: true }));
  assert.doesNotMatch(html, /_download/);
});

test("copy link: the page header exposes a Copy link button carrying the slug", () => {
  const html = layout(pageView());
  assert.match(
    html,
    /<button type="button" class="button secondary" data-copy-slug="kb25\/notes" data-copy-link>Copy link<\/button>/
  );
});

test("copy link: the sidebar ⋯ menu offers Copy link for a page", () => {
  const html = layout(
    pageView({ tree: [node({ slug: "kb25/guide", title: "Guide" })] })
  );
  assert.match(html, /<button type="button" data-copy-slug="kb25\/guide">Copy link<\/button>/);
});

test("copy link: folders also get a Copy link (header + ⋯ menu)", () => {
  const html = folderLayout(
    folderView({ tree: [node({ slug: "kb25/box", title: "Box", isFolder: true })] })
  );
  // Header button copies the folder's own slug…
  assert.match(html, /data-copy-slug="kb25\/box" data-copy-link>Copy link<\/button>/);
  // …and the sidebar row for a folder offers it too.
  assert.match(html, /<button type="button" data-copy-slug="kb25\/box">Copy link<\/button>/);
});

test("copy link: the shortcut script binds Cmd/Ctrl+Shift+L and copies the slug", () => {
  const html = layout(pageView());
  // Shift-gated L key, distinct from the plain Cmd/Ctrl+E / +S shortcuts.
  assert.match(html, /event\.shiftKey/);
  assert.match(html, /key\.toLowerCase\(\) !== "l"/);
  // It reads the current page's button, falling back to the active sidebar row.
  assert.match(html, /querySelector\("\[data-copy-link\]"\)/);
});

test("copy link: Help dialog documents the copy-link shortcut", () => {
  const html = layout(pageView());
  assert.match(html, /Copy this page's relative link/);
});

test("copy link: non-editable / rootless views omit the header Copy link button", () => {
  const html = layout(pageView({ canEdit: false, activeSlug: "", isArchiveView: true }));
  // No header button is rendered (the script's [data-copy-link] selector remains
  // but is inert without a matching element), so no copyable header control.
  assert.doesNotMatch(html, /data-copy-link>/);
});

test("issue #4: the sidebar Create menu offers Page and Folder", () => {
  const html = layout(pageView());
  assert.match(html, /<summary class="sidebar-link">Create<\/summary>/);
  assert.match(html, /action="\/_create">\s*<input[^>]*value="kb25"[^>]*>\s*<button type="submit">Page<\/button>/);
  // Folder asks for its name in the folder dialog, not in a box inside the menu.
  assert.match(
    html,
    /<button type="button" data-folder-new data-folder-parent="kb25" data-folder-parent-title="KB25">Folder<\/button>/
  );
  // The old single-purpose button is gone.
  assert.doesNotMatch(html, /Create page/);
});

test("only real folders render a folder icon — content sections do not", () => {
  const html = layout(
    pageView({
      tree: [
        // A real folder (pure container).
        node({ slug: "kb25/box", title: "Box", isSection: true, isFolder: true }),
        // A content section: a page that happens to have children — NOT a folder.
        node({
          slug: "kb25/handbook",
          title: "Handbook",
          isSection: true,
          isFolder: false,
        }),
        // A leaf page.
        node({ slug: "kb25/notes", title: "Notes" }),
      ],
    })
  );
  // Exactly one icon instance in the markup (the folder), separate from the CSS rule.
  const icons = html.match(/class="tree-folder-icon"/g) ?? [];
  assert.equal(icons.length, 1);
});

test("only leaf pages get a dot — folders and pages-with-children do not", () => {
  const html = layout(
    pageView({
      tree: [
        // A real folder (pure container) — folder icon, no dot.
        node({ slug: "kb25/box", title: "Box", isSection: true, isFolder: true }),
        // A content section: a page with children — expand caret, no dot.
        node({
          slug: "kb25/handbook",
          title: "Handbook",
          isSection: true,
          isFolder: false,
          children: [node({ slug: "kb25/handbook/intro", title: "Intro" })],
        }),
        // A leaf page — gets the dot.
        node({ slug: "kb25/notes", title: "Notes" }),
      ],
    })
  );
  // Two leaf pages in the tree (Notes + the nested Intro), so exactly two dots.
  const dots = html.match(/class="tree-page-dot"/g) ?? [];
  assert.equal(dots.length, 2);
});

test("issue #4: the sidebar ⋯ menu offers New folder", () => {
  const html = layout(pageView({ tree: [node({ slug: "kb25/guide", title: "Guide" })] }));
  assert.match(
    html,
    /<button type="button" data-folder-new data-folder-parent="kb25\/guide" data-folder-parent-title="Guide">New folder<\/button>/
  );
});

test("the ⋯ menu for a folder shows Rename, not Edit/Download", () => {
  const html = layout(
    pageView({
      tree: [node({ slug: "kb25/box", title: "Box", isSection: true, isFolder: true })],
    })
  );
  // Folder menu offers Rename, opening the folder dialog for that folder…
  assert.match(
    html,
    /<button type="button" data-folder-rename data-folder-slug="kb25\/box" data-folder-title="Box">Rename<\/button>/
  );
  // …and omits the page-only Edit/Download actions for that node.
  assert.doesNotMatch(html, /href="\/_edit\/kb25\/box"/);
  assert.doesNotMatch(html, /href="\/_download\/kb25\/box"/);
});

function folderView(overrides: Partial<FolderView> = {}): FolderView {
  return {
    siteTitle: "KB",
    spaces: [{ key: "kb25", title: "KB25", archived: false }],
    spaceKey: "kb25",
    tree: [],
    activeSlug: "kb25/box",
    titles: new Map([["kb25/box", "Box"]]),
    title: "Box",
    children: [],
    ...overrides,
  };
}

test("folderLayout lists children and offers create/rename, but no Edit/Download/prose", () => {
  const html = folderLayout(
    folderView({
      children: [
        node({ slug: "kb25/box/sub", title: "Sub", isSection: true, isFolder: true }),
        node({ slug: "kb25/box/note", title: "Note" }),
      ],
    })
  );
  assert.match(html, /href="\/kb25\/box\/sub">Sub<\/a>/);
  assert.match(html, /href="\/kb25\/box\/note">Note<\/a>/);
  // Create-inside + rename controls, both opening the folder dialog.
  assert.match(
    html,
    /<button type="button" class="button secondary" data-folder-new data-folder-parent="kb25\/box" data-folder-parent-title="Box">New folder<\/button>/
  );
  assert.match(
    html,
    /<button type="button" class="button secondary" data-folder-rename data-folder-slug="kb25\/box" data-folder-title="Box">Rename<\/button>/
  );
  // A folder is not editable/downloadable and has no prose body.
  assert.doesNotMatch(html, /data-edit-link>/);
  assert.doesNotMatch(html, /_download/);
  assert.doesNotMatch(html, /class="prose"/);
});

test("folderLayout shows an empty-state when the folder has no items", () => {
  const html = folderLayout(folderView({ children: [] }));
  assert.match(html, /This folder is empty/);
});

function spacesView(overrides: Partial<SpacesView> = {}): SpacesView {
  return {
    siteTitle: "KB",
    spaces: [
      { key: "kb25", title: "KB25", summary: "Notes", icon: "📘", archived: false },
    ],
    ...overrides,
  };
}

test("TODO #1: each space card carries a ⋯ menu with Rename, Archive, Delete", () => {
  const html = spacesLayout(spacesView());
  // The card link and the menu are siblings (the menu can't nest in the <a>).
  assert.match(html, /class="space-card-wrap"/);
  assert.match(html, /<summary aria-label="Space actions">⋯<\/summary>/);
  // Edit the name in place — inline rename posting the space key + new title.
  assert.match(
    html,
    /action="\/_rename-space">[\s\S]*?name="key"[^>]*value="kb25"[\s\S]*?name="title"[^>]*value="KB25"/
  );
  assert.match(
    html,
    /action="\/_archive-space">[\s\S]*?value="kb25"[\s\S]*?<button type="submit">Archive<\/button>/
  );
  // Delete goes through a confirmation route.
  assert.match(html, /href="\/_delete-space\/kb25">Delete<\/a>/);
});

test("feedback #28: the home page links to no archive, since every space keeps its own", () => {
  const html = spacesLayout(spacesView());
  assert.doesNotMatch(html, /href="\/_archive/);
  assert.match(html, /<div class="spaces-foot">\s*<form class="new-space-form"[\s\S]*?<\/form>\s*<\/div>/);
  // Outside a space (a 404) the sidebar lists the spaces, and no archive either.
  assert.doesNotMatch(layout(pageView({ spaceKey: "", tree: [], activeSlug: "" })), /href="\/_archive/);
});

test("feedback #28: archived spaces sit apart on the home page, each restorable from its menu", () => {
  const html = spacesLayout(
    spacesView({
      spaces: [
        { key: "kb25", title: "KB25", archived: false },
        { key: "old", title: "Old notes", archived: true },
      ],
    })
  );
  const [live, archived] = html.split('<section class="spaces-archived"');
  assert.ok(archived, "an archived space gets its own section");
  assert.match(live, /href="\/kb25"/);
  assert.doesNotMatch(live, /href="\/old"/);
  assert.match(archived, /<h2 id="spaces-archived-head">Archived spaces<\/h2>/);
  assert.match(archived, /<div class="space-card-wrap is-archived">\s*<a class="space-card" href="\/old">/);
  assert.match(archived, /<form method="post" action="\/_restore\/old">\s*<button type="submit">Restore<\/button>/);
  assert.doesNotMatch(archived, /_archive-space|_rename-space/);

  // The stylesheet still carries the rule; it is the section that must be absent.
  assert.doesNotMatch(spacesLayout(spacesView()), /<section class="spaces-archived"/);
});

test("TODO #1: confirmDelete renders a scary confirmation posting to _delete-space", () => {
  const html = spacesLayout(spacesView({ confirmDelete: { key: "kb25", title: "KB25" } }));
  assert.match(html, /Delete the “KB25” space\?/);
  assert.match(html, /its Git history/);
  assert.match(
    html,
    /action="\/_delete-space\/kb25">[\s\S]*?<button class="button danger" type="submit">Delete space<\/button>/
  );
  assert.match(html, /href="\/">Cancel<\/a>/);
});

test("search: the in-space sidebar renders a combobox scoped to the space", () => {
  const html = layout(pageView());
  assert.match(html, /data-search-space="kb25"/);
  assert.match(html, /role="combobox"/);
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /aria-controls="kb-search-results"/);
  assert.match(html, /id="kb-search-results"[\s\S]*?role="listbox"/);
  // The drop strip it replaced is gone.
  assert.doesNotMatch(html, /Move to space root/);
  assert.doesNotMatch(html, /class="root-drop"/);
});

test("search: every in-space layout gets the box, since sidebarHtml carries it", () => {
  assert.match(folderLayout(folderView()), /data-search-input/);
});

test("search: views without a space render neither the box nor its script", () => {
  const html = layout(pageView({ spaceKey: "", activeSlug: "", isArchiveView: true }));
  assert.doesNotMatch(html, /data-search-space/);
  assert.doesNotMatch(html, /data-search-input/);
});

test("search: the shortcut script binds Cmd/Ctrl+K and the Help dialog documents it", () => {
  const html = layout(pageView());
  assert.match(html, /key\.toLowerCase\(\) !== "k"/);
  assert.match(html, /Search this space from the sidebar/);
});

test("search: highlighting builds <mark> nodes rather than assigning HTML", () => {
  const html = layout(pageView());
  // The endpoint sends plain text; the client must never route it through HTML.
  assert.match(html, /createElement\("mark"\)/);
  assert.doesNotMatch(html, /innerHTML/);
});

test("search: the space name takes over as the move-to-space-root drop target", () => {
  const html = layout(pageView());
  assert.match(html, /class="space-current" href="\/kb25" data-drop-slug="kb25"/);
  // MOVE_SCRIPT discovers it through the selector it already uses.
  assert.match(html, /querySelectorAll\("\[data-drop-slug\], \[data-drop-root\]"\)/);
});

test("search: the move-error banner survives, along with the code that writes to it", () => {
  const html = layout(pageView());
  assert.match(html, /class="move-error" data-move-error hidden/);
  assert.match(html, /querySelector\("\[data-move-error\]"\)/);
});

test("tree rows open with exactly one marker glyph, so carets and dots share a column", () => {
  const html = layout(
    pageView({
      tree: [
        // A page with children: gets the caret.
        node({
          slug: "kb25/handbook",
          title: "Handbook",
          isSection: true,
          children: [node({ slug: "kb25/handbook/intro", title: "Intro" })],
        }),
        // A leaf page: gets the dot, in the caret's column.
        node({ slug: "kb25/notes", title: "Notes" }),
        // A folder: spacer or caret in that column, then its own icon.
        node({ slug: "kb25/box", title: "Box", isSection: true, isFolder: true }),
      ],
    })
  );

  const rows = html.match(/<div class="tree-row">[\s\S]*?<a /g) ?? [];
  assert.equal(rows.length, 4, "one row per node, children included");
  for (const row of rows) {
    const markers = [...row.matchAll(/class="(tree-toggle|tree-toggle-spacer|tree-page-dot)"/g)];
    // Exactly one, and first — anything else would offset the glyph sideways.
    assert.equal(markers.length, 1, `expected a single marker, got ${markers.length} in ${row}`);
    assert.match(row, /^<div class="tree-row">(<button type="button" class="tree-toggle"|<span class="tree-toggle-spacer"|<svg class="tree-page-dot")/);
  }
});

test("the open page's row is marked as the current page", () => {
  const html = layout(
    pageView({
      tree: [
        node({
          slug: "kb25/handbook",
          title: "Handbook",
          isSection: true,
          children: [node({ slug: "kb25/notes", title: "Notes" })],
        }),
      ],
      activeSlug: "kb25/notes",
    })
  );

  // The whole attribute run, in order: MOVE_SCRIPT and COPY_LINK_SCRIPT select
  // `.tree a.active[data-drag-slug]`, so the class must keep its exact slot.
  assert.match(
    html,
    /class="active" aria-current="page" draggable="true" data-drag-slug="kb25\/notes"/
  );
  // One page is open, so exactly one row claims to be it.
  assert.equal([...html.matchAll(/aria-current="page"/g)].length, 1);
});

test("a view with no open page marks no row as current", () => {
  // The dashboard passes activeSlug: "", which must not match a real slug. (Its
  // corner button is marked, feedback #95, so look at the sidebar's rows alone.)
  assert.doesNotMatch(dashboardLayout(dashboardView()), /class="active" aria-current/);
});

/** A tree three groups deep on one side, so every rule below has a row to land on. */
function branchyTree(): PageNode[] {
  return [
    node({
      slug: "kb25/handbook",
      title: "Handbook",
      isSection: true,
      children: [
        node({
          slug: "kb25/handbook/intro",
          title: "Intro",
          isSection: true,
          children: [
            node({
              slug: "kb25/handbook/intro/setup",
              title: "Setup",
              isSection: true,
              children: [node({ slug: "kb25/handbook/intro/setup/mac", title: "Mac" })],
            }),
          ],
        }),
        node({
          slug: "kb25/handbook/style",
          title: "Style",
          isSection: true,
          children: [node({ slug: "kb25/handbook/style/tone", title: "Tone" })],
        }),
      ],
    }),
    node({
      slug: "kb25/ops",
      title: "Ops",
      isSection: true,
      children: [node({ slug: "kb25/ops/deploy", title: "Deploy" })],
    }),
  ];
}

/** How a group rendered: whether its <li> is shut and what its caret announces. */
function groupState(html: string, slug: string): { collapsed: boolean; ariaExpanded: string } {
  const m = html.match(
    new RegExp(
      `<li data-tree-slug="${slug.replace(/\//g, "\\/")}"( class="collapsed")?><div class="tree-row"><button type="button" class="tree-toggle" aria-label="Toggle subpages" aria-expanded="(true|false)">`
    )
  );
  assert.ok(m, `no group row for ${slug}`);
  return { collapsed: !!m[1], ariaExpanded: m[2] };
}

test("only the open page's branch renders expanded", () => {
  const html = layout(pageView({ tree: branchyTree(), activeSlug: "kb25/handbook/intro" }));

  // The ancestor, so the open row is on screen, and the open page itself, so
  // its children are listed.
  assert.deepEqual(groupState(html, "kb25/handbook"), { collapsed: false, ariaExpanded: "true" });
  assert.deepEqual(groupState(html, "kb25/handbook/intro"), { collapsed: false, ariaExpanded: "true" });
  // Below the open page, beside it, and in another branch: all shut.
  assert.deepEqual(groupState(html, "kb25/handbook/intro/setup"), { collapsed: true, ariaExpanded: "false" });
  assert.deepEqual(groupState(html, "kb25/handbook/style"), { collapsed: true, ariaExpanded: "false" });
  assert.deepEqual(groupState(html, "kb25/ops"), { collapsed: true, ariaExpanded: "false" });
});

test("a leaf deep in the tree opens every group above it and nothing else", () => {
  const html = layout(pageView({ tree: branchyTree(), activeSlug: "kb25/handbook/intro/setup/mac" }));
  for (const slug of ["kb25/handbook", "kb25/handbook/intro", "kb25/handbook/intro/setup"]) {
    assert.equal(groupState(html, slug).collapsed, false, slug);
  }
  for (const slug of ["kb25/handbook/style", "kb25/ops"]) {
    assert.equal(groupState(html, slug).collapsed, true, slug);
  }
});

test("a view with no open page renders every group collapsed", () => {
  const html = dashboardLayout(dashboardView({ tree: branchyTree() }));
  for (const slug of [
    "kb25/handbook",
    "kb25/handbook/intro",
    "kb25/handbook/intro/setup",
    "kb25/handbook/style",
    "kb25/ops",
  ]) {
    assert.equal(groupState(html, slug).collapsed, true, slug);
  }
});

function archiveView(overrides: Partial<ArchiveView> = {}): ArchiveView {
  return {
    siteTitle: "KB",
    spaces: [{ key: "kb25", title: "KB25", archived: false }],
    spaceKey: "kb25",
    spaceTitle: "KB25",
    tree: branchyTree(),
    archiveTree: [
      node({
        slug: "kb25/handbook",
        title: "Handbook",
        isSection: true,
        children: [node({ slug: "kb25/handbook/old", title: "Old", archived: true, fresh: true })],
      }),
    ],
    titles: new Map([["kb25", "KB25"]]),
    ...overrides,
  };
}

test("feedback #28: a space's archive lists its archived pages beside its ordinary sidebar", () => {
  const html = archiveLayout(archiveView());
  assert.match(html, /<title>KB25 · Archive · KB<\/title>/);
  const content = html.match(/<article class="prose">[\s\S]*?<\/article>/)?.[0] ?? "";
  assert.match(content, /<a href="\/kb25\/handbook\/old">Old<\/a>/);
  // The folder holding it is a label, not a link: it is not archived itself.
  assert.match(content, /<span class="tree-label">Handbook<\/span>/);
  // The sidebar is the space's own: groups start shut, rows drag.
  assert.match(sidebarTree(html), /<li [^>]*class="collapsed"/);
  assert.match(sidebarTree(html), /data-drag-slug=/);
  assert.match(html, /<dialog class="label-dialog"/);
  assert.match(html, /<dialog class="folder-dialog"/);
  assert.match(html, /<script>[\s\S]*?data-move-error/);
});

test("feedback #28: the sidebar's Archive link opens this space's archive, marked while on it", () => {
  assert.match(layout(pageView()), /<a class="sidebar-link" href="\/_archive\?space=kb25">Archive<\/a>/);
  assert.match(
    archiveLayout(archiveView()),
    /<a class="sidebar-link active" href="\/_archive\?space=kb25" aria-current="page">Archive<\/a>/
  );
  assert.match(layout(pageView({ spaceKey: "a b&c" })), /href="\/_archive\?space=a%20b%26c"/);
});

test("feedback #28: an empty archive says so, by its space's name", () => {
  const html = archiveLayout(archiveView({ archiveTree: [] }));
  assert.match(html, /No archived pages in <strong>KB25<\/strong>\./);
});

/**
 * Nothing about the tree is remembered across navigation: the server decides
 * what is open, and the script only carries hand-opened groups over a reload of
 * the very same page. None of this executes under `npm test`, so these assert
 * on the emitted source; the runtime behaviour has to be driven in a browser.
 */
test("the collapse scripts keep nothing beyond a reload of the same page", () => {
  const html = layout(pageView());
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const place = scripts.find((s) => s.includes("sessionStorage.getItem(EXPANDED_KEY)"));
  const move = scripts.find((s) => s.includes("sessionStorage.setItem(EXPANDED_KEY"));
  assert.ok(place, "the script that reopens the tree is emitted with the page");
  assert.ok(move, "the script that writes the hand-off is emitted with the page");

  // Both ends of the hand-off agree on its key, and localStorage is only ever
  // cleared of what older versions left there.
  for (const src of [place, move]) {
    assert.match(src, /const EXPANDED_KEY = "kb:expanded";/);
    assert.doesNotMatch(src, /localStorage\.setItem/);
  }
  assert.match(move, /localStorage\.removeItem\("kb:collapsed"\)/);
  // The hand-off is consumed by whichever page loads next, and honoured only
  // when that load is a reload of the URL that wrote it.
  assert.match(place, /sessionStorage\.removeItem\(EXPANDED_KEY\)/);
  assert.match(place, /saved\.url === location\.href && nav && nav\.type === "reload"/);
  // The row is scrolled into view by moving the sidebar's own scroll box, so
  // the window never travels with it.
  assert.match(place, /pane\.scrollTop \+=/);
});

/**
 * A browser may paint while it is still parsing the article and the scripts at
 * the end of <body>. When those scripts placed the tree, such a paint showed the
 * top of it for a frame before it jumped to the open page's row.
 */
test("the sidebar is opened and scrolled before the page can paint it", () => {
  const html = layout(pageView());
  const aside = html.match(/<aside class="sidebar">[\s\S]*?<\/aside>/)?.[0];
  assert.ok(aside, "the page has a sidebar");
  // The placing script runs straight after the tree, and the marker that lifts
  // the paint hold follows it: Chromium lifts the hold as soon as the marker is
  // inserted, so a marker wrapping the script would lift it too early.
  assert.match(
    aside,
    /<\/nav>\s*<script>[\s\S]*?pane\.scrollTop \+=[\s\S]*?<\/script>\s*<span id="kb-sidebar-placed" hidden><\/span>\s*<\/aside>$/
  );
  assert.match(html, /<head>[\s\S]*<link rel="expect" href="#kb-sidebar-placed" blocking="render" \/>[\s\S]*<\/head>/);
  // Nothing after the sidebar moves it any more.
  assert.doesNotMatch(html.slice(html.indexOf("</aside>")), /scrollTop \+=/);
});

test("every view with a sidebar holds the first paint for it, and only those", () => {
  const views: Array<[string, string]> = [
    ["page", layout(pageView())],
    ["archived page", layout(pageView({ isArchiveView: true }))],
    ["outside a space", layout(pageView({ spaceKey: "", tree: [], activeSlug: "" }))],
    ["folder", folderLayout(folderView())],
    ["edit", editLayout(editView())],
    ["dashboard", dashboardLayout(dashboardView())],
    ["spaces", spacesLayout(spacesView())],
    ["update gate", updateGateLayout(gateView())],
  ];
  for (const [name, html] of views) {
    const sidebar = html.includes('<aside class="sidebar">');
    assert.equal(/<link rel="expect" href="#kb-sidebar-placed" blocking="render" \/>/.test(html), sidebar, name);
    // Without its marker, a held page would stay unpainted until it all parsed.
    if (sidebar) assert.match(html, /<span id="kb-sidebar-placed" hidden><\/span>\s*<\/aside>/, name);
  }
});

test("a shift-click range skips rows folded away inside a collapsed group", () => {
  const html = layout(pageView());
  const move = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes("function selectRange"));
  assert.ok(move, "the selection script is emitted with the page");
  // Groups start collapsed, so a range across top-level rows would otherwise
  // sweep up every hidden descendant between them and drag it along.
  assert.match(move, /if \(orderedLinks\[i\]\.offsetParent !== null\) selected\.add/);
});

test("issue #2: every group gets an insertion line above each row and one closing it", () => {
  const html = layout(
    pageView({
      tree: [
        node({
          slug: "kb25/handbook",
          title: "Handbook",
          isSection: true,
          children: [node({ slug: "kb25/handbook/intro", title: "Intro" })],
        }),
        node({ slug: "kb25/notes", title: "Notes" }),
      ],
    })
  );

  // Top level: above handbook, above notes, and one appending to the space root.
  assert.match(html, /<li class="drop-line" data-drop-line data-drop-parent="kb25" data-drop-before="kb25\/handbook"><\/li><li data-tree-slug="kb25\/handbook"[^>]*>/);
  assert.match(html, /<li class="drop-line" data-drop-line data-drop-parent="kb25" data-drop-before="kb25\/notes"><\/li><li data-tree-slug="kb25\/notes">/);
  // The closing line of a group carries no anchor — that means "append here".
  assert.match(html, /<li class="drop-line" data-drop-line data-drop-parent="kb25"><\/li><\/ul>/);
  // A child group reports its own parent, so a drop there nests rather than lifts.
  assert.match(html, /data-drop-parent="kb25\/handbook" data-drop-before="kb25\/handbook\/intro"/);
  assert.match(html, /<li class="drop-line" data-drop-line data-drop-parent="kb25\/handbook"><\/li>/);

  // Zero height, invisible until targeted: a tree at rest looks untouched. The
  // 2px indicator straddles a row boundary, so it must not take the hit test from
  // the row edge the pointer is aiming at — that would swallow the dragover.
  assert.match(html, /\.tree \.drop-line\{position:relative; height:0; pointer-events:none\}/);
  assert.match(html, /\.tree \.drop-line::before\{[^}]*opacity:0/);
  assert.match(html, /\.tree \.drop-line\.drop-line-active::before\{opacity:1\}/);
});

test("issue #2: the archive's list of pages renders no insertion lines, since it cannot drag", () => {
  const html = archiveLayout(archiveView());
  const content = html.match(/<article class="prose">[\s\S]*?<\/article>/)?.[0] ?? "";
  assert.doesNotMatch(content, /data-drop-line/);
});

test("issue #2: a line drop posts to /_reorder and stays on the current page", () => {
  const html = layout(pageView());
  assert.match(html, /fetch\(url, \{/);
  assert.match(html, /"\/_reorder",/);
  assert.match(html, /parentSlug: line\.getAttribute\("data-drop-parent"\)/);
  assert.match(html, /beforeSlug: line\.getAttribute\("data-drop-before"\)/);
  // Arranging pages reloads in place; only a page that moved is followed.
  assert.match(html, /window\.location\.reload\(\)/);
});

test("copy link: a toast is created up front and rises from below on copy", () => {
  const html = layout(pageView());
  // Built on init, not on first use, so the aria-live region pre-exists its message.
  assert.match(html, /createElement\("div"\)/);
  assert.match(html, /toast\.setAttribute\("aria-live", "polite"\)/);
  // The wording names what was copied; a control with no label copies a link.
  assert.match(html, /\(label \|\| "Link"\) \+ " copied"/);
  assert.match(html, /"Copy failed"/);
  // Class flip is deferred a frame so the offscreen start position gets painted.
  assert.match(html, /requestAnimationFrame\(\(\) => toast\.classList\.add\("is-visible"\)\)/);
  // Travels up from below the bottom edge, and fades in place under reduced motion.
  assert.match(html, /\.toast\{[\s\S]*?transform:translate\(-50%,calc\(100% \+ 24px\)\)/);
  assert.match(html, /\.toast\.is-visible\{opacity:1; transform:translate\(-50%,0\)\}/);
  assert.match(html, /prefers-reduced-motion:reduce\)\{[\s\S]*?\.toast\{transform:translate\(-50%,0\)/);
  // The toast carries the wording now, so the button no longer swaps its label.
  assert.doesNotMatch(html, /copyLabel/);
});

test("notes: the page view carries its notes as an escaped JSON payload", () => {
  const html = layout(
    pageView({
      notes: [
        {
          id: "n7k2m4x8",
          kind: "task",
          at: "2026-08-10T09:12:04Z",
          by: "alice",
          quote: "restart the workers",
          text: 'Stale — use <b>rolling</b> restart & "the script".',
          line: 4,
        },
      ],
    })
  );
  assert.match(html, /<div id="kb25-notes" hidden data-slug="kb25\/notes" data-notes="/);
  // Everything that could break out of the attribute or the document is escaped.
  assert.match(html, /&quot;n7k2m4x8&quot;/);
  assert.match(html, /&lt;b&gt;rolling&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>rolling<\/b>/);
});

test("notes: the payload ships even with no notes, so the composer can post", () => {
  const html = layout(pageView());
  assert.match(html, /data-slug="kb25\/notes" data-notes="\[\]"/);
  assert.match(html, /fetch\("\/_notes\/" \+ slug/);
});

test("notes: highlights are built as nodes, never assigned as HTML", () => {
  const html = layout(pageView());
  assert.match(html, /document\.createElement\("mark"\)/);
  assert.match(html, /createTreeWalker\(block, NodeFilter\.SHOW_TEXT\)/);
  // The whole feature writes user- and agent-authored text into the page.
  assert.doesNotMatch(html, /innerHTML/);
});

test("notes: a link in a note's text is drawn as an anchor, still without HTML", () => {
  const html = layout(
    pageView({
      notes: [
        {
          id: "d1ggvluu",
          kind: "agent",
          at: "2026-09-11T11:36:25Z",
          by: "agent",
          text: "See FDT-230.",
          segments: [{ text: "See " }, { text: "FDT-230", href: "/data/fdt-230" }],
          line: 4,
        },
      ],
    })
  );
  // The segments ride along in the payload the client reads.
  assert.match(html, /&quot;href&quot;:&quot;\/data\/fdt-230&quot;/);
  // And are put on a real anchor, node by node, never as markup.
  assert.match(html, /link\.href = segment\.href/);
  assert.match(html, /link\.textContent = segment\.text/);
  assert.match(html, /createTextNode\(segment\.text\)/);
  assert.doesNotMatch(html, /innerHTML/);
});

test("notes: a note with no links falls back to its plain text", () => {
  const html = layout(pageView());
  assert.match(html, /if \(!note\.segments\) \{\n\s*target\.textContent = note\.text;/);
});

test("notes: the composer keeps the selection alive across its own mousedown", () => {
  const html = layout(pageView());
  // Without this the button collapses the selection before the click fires.
  assert.match(html, /addButton\.addEventListener\("mousedown", \(event\) => event\.preventDefault\(\)\)/);
});

test("notes: whitespace normalization survives the template literal intact", () => {
  const html = layout(pageView());
  // A single backslash here would make this /s+/ and quietly break every quote
  // containing the letter s.
  assert.match(html, /text\.replace\(\/\\s\+\/g, " "\)/);
});

test("notes: a read-only or archive view ships neither the payload nor the script", () => {
  for (const view of [pageView({ canEdit: false }), pageView({ isArchiveView: true })]) {
    const html = layout(view);
    assert.doesNotMatch(html, /id="kb25-notes"/);
    assert.doesNotMatch(html, /_notes\//);
  }
});

test("notes: a note is rewritten and re-typed in its own card", () => {
  const html = layout(pageView());
  // Editing swaps the card in place rather than opening a second panel...
  assert.match(html, /edit\.addEventListener\("click", \(event\) => swap\(true, event\)\)/);
  // ...and that click stops short of the document: redrawing detaches the very
  // button that was clicked, and the outside-click handler would find no popover
  // above the orphan and close the card out from under the editor.
  assert.match(html, /const swap = \(editing, event\) => \{\s*if \(event\) event\.stopPropagation\(\);/);
  // ...and saving posts the new text and kind against the note's own id, so the
  // note keeps its anchor instead of being resolved and written again.
  assert.match(
    html,
    /send\(\{ op: "edit", noteId: note\.id, text: text, kind: picker\.kind\(\) \}, save\)/
  );
  // The kind switch is the composer's, so both paths offer all three kinds.
  assert.match(html, /function kindPicker\(current, onChange\)/);
  assert.match(html, /const picker = kindPicker\(note\.kind, \(kind\) =>/);
  assert.match(html, /const picker = kindPicker\("highlight", \(kind\) =>/);
});

test("notes: the switch offers highlight, remark, task — highlight first", () => {
  const html = layout(pageView());
  assert.match(
    html,
    /\["highlight", "Highlight",[^\]]+\],\s*\["remark", "Remark",[^\]]+\],\s*\["task", "Task",/
  );
  // A highlight is the mark itself, so it is the one kind that saves empty —
  // which is the whole point of not having to type "!!" into a remark.
  assert.equal(html.split(/!text && picker\.kind\(\) !== "highlight"/).length - 1, 2);
  // ...and the card it is read in shows no empty text block where its words aren't.
  assert.match(html, /if \(note\.text\) \{\s*const body = document\.createElement\("div"\)/);
});

test("notes: a highlight has no text box, in the composer or the editor", () => {
  const html = layout(pageView());
  // Feedback #137: words on a highlight are what a remark is for. The box is
  // hidden for the kind, not emptied, so a remark's words survive a detour.
  assert.match(html, /field\.hidden = kind === "highlight";/);
  assert.doesNotMatch(html, /needs no words/);
  // Both forms send a highlight with no words, whatever was typed before.
  assert.equal(
    html.split('const text = picker.kind() === "highlight" ? "" : field.value.trim();').length - 1,
    2
  );
  // Both refit the box when the kind changes, and with no box Save takes the
  // keyboard, so Enter marks the phrase.
  assert.equal(html.split(/fitField\(field, kind\);\s*focusForm\(field, save\);/).length - 1, 2);
  assert.match(html, /\(field\.hidden \? save : field\)\.focus\(\)/);
  // Cmd/Ctrl+Enter and Escape are heard off the box too, since a highlight has none.
  assert.match(html, /actions\.addEventListener\("keydown", onKey\)/);
  assert.match(html, /composer\.addEventListener\("keydown", \(event\) =>/);
});

test("notes: tasks are purple, highlights underline yellow, remarks stay teal", () => {
  const html = layout(pageView());
  // Every theme block defines both palettes; one missing them renders unstyled.
  // Five: light, dark, the OS's dark, the chat drawer, which is always dark,
  // and print, which is always light.
  assert.equal(html.split("--task-bg:").length - 1, 5);
  assert.equal(html.split("--highlight-bg:").length - 1, 5);
  assert.match(html, /--task-pin:#a855f7/);
  // The highlight pin is the one token that cannot be shared across themes: a
  // yellow dark enough to be seen on white disappears on the dark page.
  assert.equal(html.split("--highlight-pin:#9aa300").length - 1, 2);
  assert.equal(html.split("--highlight-pin:#e2e800").length - 1, 3);
  // The kind's palette rides on the element, so the rules that draw a note are
  // shared and a remark keeps the teal it always had.
  assert.match(html, /\.note-mark\.is-task,[^{]+\{\s*--note-bg:var\(--task-bg\)/);
  assert.match(html, /\.note-mark\.is-highlight,[^{]+\{\s*--note-bg:var\(--highlight-bg\)/);
  assert.match(html, /\.note-kind\.is-remark\{background:var\(--surface-hover\)/);
  assert.match(html, /mark\.className = "note-mark is-" \+ note\.kind/);
  // In prose, a highlight is only a yellow underline: it does not repaint the
  // words or cover them with the palette used by its pin and kind badge.
  assert.match(
    html,
    /\.prose mark\.note-mark\.is-highlight\{\s*background:transparent; color:inherit;[^}]+text-decoration-line:underline; text-decoration-color:var\(--note-pin\)/
  );
  assert.match(
    html,
    /\.prose mark\.note-mark\.is-highlight\.is-active\{\s*background:transparent; text-decoration-thickness:/
  );
  // One pin per block, coloured by the loudest kind on it.
  assert.match(html, /pin\.classList\.toggle\("is-task", loudest === "task"\)/);
  assert.match(html, /pin\.classList\.toggle\("is-highlight", loudest === "highlight"\)/);
});

test("notes: an agent's note is pink, and a reader can only resolve it", () => {
  const html = layout(pageView());
  // Every theme block defines the palette; one missing it renders unstyled.
  for (const token of [
    "--agent-bg:",
    "--agent-bg-strong:",
    "--agent-fg:",
    "--agent-pin:",
    "--agent-border:",
  ]) {
    // Light, dark, the OS's dark, the always-dark chat drawer, and print.
    assert.equal(html.split(token).length - 1, 5, token + " is not in all five theme blocks");
  }
  // Pink is legible on white and on black, so the pin carries one value across
  // all five — the split the highlight's yellow needs is not needed here.
  assert.equal(html.split("--agent-pin:#ff2d87").length - 1, 5);
  assert.match(html, /\.note-mark\.is-agent,[^{]+\{\s*--note-bg:var\(--agent-bg\)/);
  // No .note-kind-option, because the switch never offers a kind nobody can
  // write — so the chip needs a name from somewhere other than KINDS.
  assert.doesNotMatch(html, /\.note-kind-option\.is-agent/);
  assert.match(html, /const LABELS = \{[^}]*agent: "Agent"/);
  // The pin is coloured for it above a remark and below a task, and colouring it
  // at all takes a fourth toggle — without one the pin falls back to the base
  // token and an agent note reads as a remark.
  assert.match(html, /kinds\.includes\("task"\)\s*\? "task"\s*: kinds\.includes\("agent"\)/);
  assert.match(html, /pin\.classList\.toggle\("is-agent", loudest === "agent"\)/);
  // Resolve and nothing else: an agent's note is the agent's own words.
  assert.match(html, /if \(note\.kind !== "agent"\) \{\s*const edit = actionButton\("Edit"/);
  // And the chip names the writer, so the byline does not say it twice.
  assert.match(html, /const by = note\.kind === "agent" \? "" : note\.by;/);
});

test("feedback #45: a note's card copies its ID, as the tasks dashboard does", () => {
  const html = layout(pageView());
  // After Resolve, on every kind, and handed to the page's one copy handler.
  assert.match(html, /actions\.appendChild\(resolve\);[\s\S]*?const ref = slug \+ "#" \+ note\.id;\s*const copy = actionButton\("Copy ID", "secondary"\);\s*copy\.setAttribute\("data-copy-slug", ref\);\s*copy\.setAttribute\("data-copy-label", "Note ID"\);/);
  assert.ok(html.indexOf("<script>" + "\n(() => {\n  function fallbackCopy") >= 0, "the copy handler ships with the page");
});

test("feedback #46: an agent's note offers to take down all of its notes on the page", () => {
  const html = layout(pageView());
  // Only beside an agent's note, and only when the page has more than one.
  assert.match(html, /const agentIds = notes\.filter\(\(note\) => note\.kind === "agent"\)\.map\(\(note\) => note\.id\);\s*if \(agentIds\.length > 1 && shown\.some\(\(note\) => note\.kind === "agent"\)\) \{/);
  assert.match(html, /actionButton\("Resolve all " \+ agentIds\.length \+ " agent notes", "secondary"\)/);
  // The ids the page showed, so a note left since then is not taken down unseen.
  assert.match(html, /send\(\{ op: "resolve-agent", noteIds: agentIds\.join\(" "\) \}, all\);/);
  assert.match(html, /\.note-popover-foot\{border-top:1px solid var\(--line\); padding-top:10px\}/);
});

test("feedback #50: a note's write is shown in place, without reloading the page", () => {
  const html = layout(pageView());
  // A write that went through brings the notes up to date where they are.
  assert.match(html, /if \(result\.ok\) refresh\(\);/);
  assert.doesNotMatch(html, /if \(result\.ok\) window\.location\.reload\(\);/);
  // From a fresh copy of the page, whose blocks must line up with the ones
  // shown; one that has changed in some other way is reloaded instead.
  assert.match(html, /fetch\(location\.href, \{ cache: "no-store" \}\)/);
  assert.match(html, /if \(html === null \|\| !adopt\(new DOMParser\(\)\.parseFromString\(html, "text\/html"\)\)\) \{\s*window\.location\.reload\(\);/);
  assert.match(html, /if \(blocks\.length !== nextBlocks\.length\) return false;/);
  assert.match(html, /if \(blocks\[i\]\.getAttribute\("data-src-hash"\) !== nextBlocks\[i\]\.getAttribute\("data-src-hash"\)\) return false;/);
  // The old marks and pins come off before the new ones go on.
  assert.match(html, /unpaint\(\);\s*blocks\.forEach\(/);
  assert.match(html, /byId\.clear\(\);\s*for \(const note of notes\) byId\.set\(note\.id, note\);\s*paint\(\);/);
  // Still built from text, never from the fetched page's markup.
  assert.doesNotMatch(html, /innerHTML/);
});

test("notes: the kind switch gets its own row, so no kind is clipped", () => {
  const html = layout(pageView());
  // Three kinds beside Cancel and Save overflow the 320px panel, and .note-kinds
  // hides its overflow — which silently swallowed the third option.
  assert.match(html, /\.note-kinds\{display:flex; flex:1 0 100%/);
  assert.match(html, /\.note-composer-actions,\.note-card-actions\{[^}]*flex-wrap:wrap/);
});

test("notes: the pin finds a legal host inside list blocks", () => {
  const html = layout(pageView());
  // A <button> is invalid as a direct child of <ul>/<ol>. A table's block is
  // the .table-wrap around it, which takes the pin itself, outside the scroller
  // that would clip it.
  assert.match(html, /if \(tag === "UL" \|\| tag === "OL"\) return block\.querySelector\("li"\)/);
  assert.doesNotMatch(html, /tag === "TABLE"/);
});

test("feedback #39: a wide page scrolls inside the column, never the whole page sideways", () => {
  const html = layout(pageView());
  // The column may be narrower than its widest content, so that content
  // scrolls inside it and "On this page" stays in the window.
  assert.match(html, /\.content\{flex:1; min-width:0;/);
  assert.match(html, /\.prose \.table-scroll\{overflow-x:auto\}/);
  assert.match(html, /\.prose\{max-width:var\(--maxw\); overflow-wrap:break-word\}/);
  // The page's buttons wrap once the title can give up no more room.
  assert.match(html, /\.page-head > :first-child\{flex:1 1 0\}/);
  assert.match(html, /\.actions\{[^}]*flex:0 1 auto/);
});

test("dashboard: the corner button links to the space being viewed", () => {
  const html = layout(pageView());
  assert.match(html, /class="dash-button" href="\/_dashboard\?space=kb25"/);
});

test("dashboards: the corner button is named for the hub it opens", () => {
  const html = layout(pageView());
  assert.match(html, /class="dash-button"[^>]*aria-label="Dashboards" title="Dashboards"/);
  assert.doesNotMatch(html, /Notes dashboard/);
});

test("dashboards: the hub lists each report as a card with its number", () => {
  const html = dashboardsLayout(dashboardsView());
  assert.match(html, /<title>KB25 · Dashboards · KB<\/title>/);
  assert.match(
    html,
    /<a class="hub-card" href="\/_dashboard\/tasks\?space=kb25">\s*<span class="hub-title">Open tasks<\/span>/
  );
  assert.match(html, /<span class="stat-value">3<\/span> <span class="stat-label">open tasks<\/span>/);
  assert.match(html, /<span class="hub-desc">Task notes left on pages\.<\/span>/);
});

test("dashboards: the hub opens with the space's page, diagram, image and widget counts", () => {
  const html = dashboardsLayout(dashboardsView());
  const stat = (value: string, label: string) =>
    new RegExp(`<div class="stat-card">\\s*<span class="stat-value">${value}</span>\\s*<span class="stat-label">${label}</span>`);
  assert.match(html, stat("12", "pages"));
  assert.match(html, stat("3", "diagrams"));
  assert.match(html, stat("4", "images"));
  assert.match(html, stat("2", "widgets"));
  // In that order, above the report cards, as the space at a glance.
  const order = ["pages", "diagrams", "images", "widgets"].map((label) =>
    html.indexOf(`<span class="stat-label">${label}</span>`)
  );
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(html.indexOf('class="stat-row"') < html.indexOf('class="hub-grid"'));

  const one = dashboardsLayout(dashboardsView({ overview: { pages: 1, diagrams: 1, images: 1, widgets: 1 } }));
  assert.match(one, stat("1", "page"));
  assert.match(one, stat("1", "diagram"));
  assert.match(one, stat("1", "image"));
  assert.match(one, stat("1", "widget"));
  const none = dashboardsLayout(dashboardsView({ overview: { pages: 0, diagrams: 0, images: 0, widgets: 0 } }));
  assert.match(none, stat("0", "pages"));
  assert.match(none, stat("0", "diagrams"));
  assert.match(none, stat("0", "images"));
  assert.match(none, stat("0", "widgets"));
});

test("dashboards: a card's link and words are escaped", () => {
  const html = dashboardsLayout(
    dashboardsView({
      cards: [
        {
          href: "/_dashboard/labels?space=kb25&label=a",
          title: "<b>x</b>",
          description: "a & b",
          value: "1",
          valueLabel: "label",
        },
      ],
    })
  );
  assert.match(html, /href="\/_dashboard\/labels\?space=kb25&amp;label=a"/);
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.match(html, /a &amp; b/);
});

test("dashboards: the hub switches between its space and every space", () => {
  const scopes = (html: string) => html.match(/<nav class="dash-scope"[\s\S]*?<\/nav>/)?.[0] ?? "";
  const space = scopes(dashboardsLayout(dashboardsView()));
  assert.match(space, /aria-label="Report on"/);
  assert.match(space, /<a href="\/_dashboard\?space=kb25" aria-current="page">KB25<\/a>/);
  assert.match(space, /<a href="\/_dashboard\?space=kb25&amp;scope=all">All spaces<\/a>/);

  const all = scopes(allSpacesDashboardsLayout(allSpacesView()));
  assert.match(all, /<a href="\/_dashboard\?space=kb25">KB25<\/a>/);
  assert.match(all, /<a href="\/_dashboard\?space=kb25&amp;scope=all" aria-current="page">All spaces<\/a>/);
});

test("dashboards: the space in the switch is named, escaped, and its key encoded", () => {
  const html = dashboardsLayout(dashboardsView({ spaceKey: "a b&c", spaceTitle: "<i>R&D</i>" }));
  assert.match(html, /<a href="\/_dashboard\?space=a%20b%26c" aria-current="page">&lt;i&gt;R&amp;D&lt;\/i&gt;<\/a>/);
  assert.match(html, /href="\/_dashboard\?space=a%20b%26c&amp;scope=all"/);
});

test("dashboards: every space's hub adds up the spaces' numbers", () => {
  const html = allSpacesDashboardsLayout(allSpacesView());
  assert.match(html, /<title>All spaces · Dashboards · KB<\/title>/);
  const stat = (value: string, label: string) =>
    new RegExp(`<div class="stat-card">\\s*<span class="stat-value">${value}</span>\\s*<span class="stat-label">${label}</span>`);
  assert.match(html, stat("2", "spaces"));
  assert.match(html, stat("30", "pages"));
  assert.match(html, stat("3", "diagrams"));
  assert.match(html, stat("6", "images"));
  assert.match(html, stat("1", "widget"));
  assert.match(html, stat("9", "open tasks"));
  assert.match(html, stat("12", "labelled pages"));
  assert.ok(html.indexOf('class="stat-row"') < html.indexOf('class="space-stats"'));
  // Still the hub, which the corner marks as the page open.
  assert.match(html, /class="dash-button"[^>]*aria-current="page"/);
});

test("dashboards: every space's hub has a row per space, whose name opens its own hub", () => {
  const html = allSpacesDashboardsLayout(allSpacesView());
  assert.match(
    html,
    /<thead><tr><th scope="col">Space<\/th><th scope="col">Pages<\/th><th scope="col">Diagrams<\/th><th scope="col">Images<\/th><th scope="col">Widgets<\/th><th scope="col">Open tasks<\/th><th scope="col">Labelled pages<\/th><\/tr><\/thead>/
  );
  assert.match(
    html,
    /<tr class="is-current">\s*<th scope="row"><a href="\/_dashboard\?space=kb25">KB25<\/a><\/th><td>10<\/td><td>1<\/td><td>2<\/td><td>0<\/td><td>3<\/td><td>4<\/td>\s*<\/tr>/
  );
  assert.match(
    html,
    /<tr>\s*<th scope="row"><a href="\/_dashboard\?space=physics"><span class="space-stats-icon" aria-hidden="true">⚛️<\/span>Physics<\/a><\/th><td>20<\/td><td>2<\/td><td>4<\/td><td>1<\/td><td>6<\/td><td>8<\/td>\s*<\/tr>/
  );
});

test("dashboards: a space's name and key are escaped in every space's hub", () => {
  const html = allSpacesDashboardsLayout(
    allSpacesView({
      rows: [{ key: "a b&c", title: "<b>x</b>", icon: "<i>", stats: allSpacesView().rows[0]!.stats }],
    })
  );
  assert.match(html, /<a href="\/_dashboard\?space=a%20b%26c"><span class="space-stats-icon" aria-hidden="true">&lt;i&gt;<\/span>&lt;b&gt;x&lt;\/b&gt;<\/a>/);
});

test("dashboards: every space's hub with no live space says so", () => {
  const html = allSpacesDashboardsLayout(allSpacesView({ rows: [] }));
  assert.match(html, /<p class="dash-empty">Every space is archived\.<\/p>/);
  assert.doesNotMatch(html, /class="space-stats"/);
  assert.match(html, /<span class="stat-value">0<\/span>\s*<span class="stat-label">spaces<\/span>/);
});

test("dashboards: the tasks report links back to the hub", () => {
  const html = dashboardLayout(dashboardView());
  assert.match(html, /<a class="dash-back" href="\/_dashboard\?space=kb25">← Dashboards<\/a>/);
});

test("dashboard: no button outside a space, where it would report on nothing", () => {
  // The spaces home page has no current space — the same reason it ships no
  // sidebar search.
  const html = spacesLayout({
    siteTitle: "KB",
    spaces: [{ key: "kb25", title: "KB25", archived: false }],
  } satisfies SpacesView);
  // The stylesheet still carries the rule — it is the anchor that must be absent.
  assert.doesNotMatch(html, /class="dash-button"/);
  assert.doesNotMatch(html, /href="\/_dashboard/);
});

test("gallery: the corner button sits right after the chat's and opens this space's gallery", () => {
  const html = layout(pageView());
  assert.match(
    html,
    /data-chat-open[^>]*>[\s\S]*?<\/button>\s*<a class="gallery-button" href="\/_gallery\?space=kb25" aria-label="Gallery"/
  );
});

test("gallery: no button outside a space, and the key is URL-encoded inside one", () => {
  const home = spacesLayout({
    siteTitle: "KB",
    spaces: [{ key: "kb25", title: "KB25", archived: false }],
  } satisfies SpacesView);
  assert.doesNotMatch(home, /class="gallery-button"/);
  assert.match(layout(pageView({ spaceKey: "a b&c" })), /href="\/_gallery\?space=a%20b%26c"/);
});

test("feedback #95: the corner marks the button of the page you are on, and only it", () => {
  const marked = (html: string) =>
    [...html.matchAll(/<a class="([\w-]+-button)"[^>]*aria-current="(\w+)"/g)].map((m) => `${m[1]}=${m[2]}`);
  assert.deepEqual(marked(galleryLayout(galleryView())), ["gallery-button=page"]);
  assert.deepEqual(marked(dashboardsLayout(dashboardsView())), ["dash-button=page"]);
  // A report is under the hub rather than the hub itself.
  assert.deepEqual(marked(dashboardLayout(dashboardView())), ["dash-button=true"]);
  assert.deepEqual(marked(labelsDashboardLayout(labelsView())), ["dash-button=true"]);
  // A space's instructions, read or edited, are the instructions button's page.
  const instructions = { activeSlug: "kb25/_instructions", title: "KB25 instructions" };
  assert.deepEqual(marked(editLayout(editView(instructions))), ["instructions-button=page"]);
  assert.deepEqual(marked(layout(pageView(instructions))), ["instructions-button=page"]);
  // An ordinary page is none of theirs, and the actions are never marked.
  assert.deepEqual(marked(layout(pageView())), []);
  assert.deepEqual(marked(editLayout(editView())), []);
  assert.doesNotMatch(galleryLayout(galleryView()), /<button[^>]*aria-current/);
});

test("feedback #95: a marked corner button wears the open chat button's look", () => {
  const html = galleryLayout(galleryView());
  const rule = html.match(/([^}]*\.chat-button\[aria-expanded="true"\][^{]*)\{([^}]*)\}/);
  assert.ok(rule, "the open chat button's rule");
  for (const button of ["gallery-button", "instructions-button", "dash-button"]) {
    assert.ok(rule[1].includes(`.${button}[aria-current]`), button);
  }
});

test("gallery: each image links to its asset URL, captioned with the reference a page uses", () => {
  const html = galleryLayout(
    galleryView({
      images: [
        { path: "diagrams/flow chart.png", size: 2_516_582, modified: 0 },
        { path: "logo.svg", size: 900, modified: 0 },
      ],
    })
  );
  assert.match(html, /<title>KB25 · Gallery · KB<\/title>/);
  assert.match(html, /<p class="gallery-count">2 images<\/p>/);
  assert.match(html, /<a class="gallery-thumb" href="\/kb25\/_assets\/diagrams\/flow%20chart\.png" data-gallery-open data-name="flow chart\.png"/);
  assert.match(html, /<img src="\/kb25\/_assets\/diagrams\/flow%20chart\.png" alt="" loading="lazy"/);
  assert.match(html, /<code class="gallery-ref" title="_assets\/diagrams\/flow chart\.png">_assets\/diagrams\/flow chart\.png<\/code>/);
  assert.match(html, /<span class="gallery-size">2\.4 MB<\/span>/);
  assert.match(html, /<span class="gallery-size">900 B<\/span>/);
});

test("gallery: each image says how many pages it is on, and links to them for the viewer", () => {
  const html = galleryLayout(
    galleryView({
      images: [
        { path: "plot.png", size: 1, modified: 0 },
        { path: "spare.png", size: 1, modified: 0 },
      ],
      pages: new Map([
        ["plot.png", [{ slug: "kb25/results", title: "Results & <Notes>" }, { slug: "", title: "Home" }]],
        ["spare.png", []],
      ]),
    })
  );
  assert.match(
    html,
    /<span class="gallery-used">On 2 pages<\/span>\s*<template data-gallery-pages><li><a href="\/kb25\/results">Results &amp; &lt;Notes&gt;<\/a><\/li><li><a href="\/">Home<\/a><\/li><\/template>/
  );
  assert.match(html, /<span class="gallery-used is-unused">Not on any page<\/span>\s*<template data-gallery-pages><\/template>/);
  assert.match(html, /<div class="gallery-viewer-pages" data-gallery-viewer-pages hidden>/);
  assert.match(html, /showPages\(link\.closest\("\.gallery-item"\)\);/);

  // Without the pages, the gallery says nothing about where an image is used.
  assert.doesNotMatch(galleryLayout(galleryView()), /class="gallery-used/);
});

test("gallery: an image's name is escaped wherever it appears", () => {
  const html = galleryLayout(galleryView({ images: [{ path: `<b>"x".png`, size: 1, modified: 0 }] }));
  assert.doesNotMatch(html, /<b>"x"/);
  assert.match(html, /data-name="&lt;b&gt;&quot;x&quot;\.png"/);
});

test("gallery: the upload is a multipart form back to the gallery, taking images only", () => {
  const html = galleryLayout(galleryView());
  assert.match(html, /<form class="gallery-upload" method="post" action="\/_gallery\?space=kb25" enctype="multipart\/form-data"/);
  assert.match(html, /<input type="file" name="image" accept="\.png,\.jpg,\.jpeg,\.gif,\.webp,\.avif,\.svg" multiple required/);
});

test("dialogs: opening one focuses the dialog, not the close button in its corner", () => {
  // A focused close button wears the browser's focus ring until clicked away.
  const gallery = galleryLayout(galleryView());
  assert.match(gallery, /<dialog class="gallery-viewer" data-gallery-viewer tabindex="-1">/);
  assert.match(gallery, /viewer\.showModal\(\);\s*\/\/[^\n]*\n\s*viewer\.focus\(\);/);
  const page = layout(pageView());
  assert.match(page, /<dialog class="help-dialog" data-help-dialog tabindex="-1">/);
  assert.match(page, /dialog\.showModal\(\);\s*else dialog\.setAttribute\("open", ""\);\s*\/\/[^\n]*\n\s*dialog\.focus\(\);/);
});

test("gallery: just-uploaded images are marked, and an empty space says so", () => {
  const html = galleryLayout(
    galleryView({
      images: [
        { path: "new.png", size: 1, modified: 0 },
        { path: "old.png", size: 1, modified: 0 },
      ],
      added: ["new.png"],
    })
  );
  assert.match(html, /<li class="gallery-item is-new">\s*<a class="gallery-thumb" href="\/kb25\/_assets\/new\.png"/);
  assert.match(html, /<li class="gallery-item">\s*<a class="gallery-thumb" href="\/kb25\/_assets\/old\.png"/);

  const empty = galleryLayout(galleryView({ images: [] }));
  assert.match(empty, /No images in <strong>KB25<\/strong> yet/);
  assert.doesNotMatch(empty, /class="gallery-grid"/);
});

test("gallery: the viewer deletes the image it shows, asking first", () => {
  const html = galleryLayout(
    galleryView({ spaceKey: "a&b", images: [{ path: `diagrams/"x".png`, size: 1, modified: 0 }] })
  );
  // Each thumbnail carries the image's path inside _assets, which the script puts in the form.
  assert.match(html, /data-gallery-open data-name="&quot;x&quot;\.png" data-path="diagrams\/&quot;x&quot;\.png"/);
  assert.match(html, /<form class="gallery-delete" method="post" action="\/_gallery\/delete" data-gallery-delete>/);
  assert.match(html, /<input type="hidden" name="space" value="a&amp;b" \/>/);
  assert.match(html, /<input type="hidden" name="image" value="" data-gallery-delete-image \/>/);
  // The first Delete only asks; the one that submits waits, hidden, behind the question.
  assert.match(html, /<button type="button" class="button danger" data-gallery-delete-ask>Delete<\/button>/);
  assert.match(
    html,
    /<span class="gallery-delete-confirm" data-gallery-delete-confirm hidden>[\s\S]*?<button type="submit" class="button danger" data-gallery-delete-submit>Delete<\/button>/
  );
  assert.match(html, /removeImage\.value = link\.dataset\.path \|\| "";/);
});

test("dashboard: the space key is URL-encoded, not pasted into the href raw", () => {
  const html = layout(pageView({ spaceKey: "a b&c" }));
  assert.match(html, /href="\/_dashboard\?space=a%20b%26c"/);
});

test("dashboard: each task links to its own note anchor, not the page top", () => {
  const html = dashboardLayout(dashboardView());
  assert.match(html, /href="\/kb25\/deploy#note-aaa11111"/);
  assert.match(html, /class="task-count">2</);
});

test("dashboard: a positional note id survives the trip into the fragment", () => {
  // A hand-written note with no id= gets an `@<line>` one; unencoded it would not
  // survive the URL, and the client decodes it back before the lookup.
  const html = dashboardLayout(
    dashboardView({
      groups: [
        {
          slug: "kb25/deploy",
          title: "Deploy",
          notes: [note({ id: "@12" })],
        },
      ],
    })
  );
  assert.match(html, /#note-%4012"/);
});

test("dashboard: each task carries a copy button holding its note reference", () => {
  const html = dashboardLayout(dashboardView());
  // Copied value is the id qualified by its page, so pasting it into a chat names
  // both; the visible label is the bare id, to match against later.
  assert.match(
    html,
    /<button type="button" class="task-copy" data-copy-slug="kb25\/deploy#aaa11111" data-copy-label="Note ID"/
  );
  assert.match(html, /<span class="task-id">aaa11111<\/span>/);
  assert.match(html, /data-copy-slug="kb25\/deploy#bbb22222"/);
});

test("dashboard: the copy button is a sibling of the row link, not nested in it", () => {
  // A <button> inside an <a> is invalid, and the click would fight the anchor.
  const html = dashboardLayout(dashboardView());
  assert.match(html, /<\/a>\s*<button type="button" class="task-copy"/);
});

test("dashboard: the copy button reuses the shared clipboard handler", () => {
  const html = dashboardLayout(dashboardView());
  // Same delegated [data-copy-slug] listener as Copy link — no second script.
  assert.match(html, /target\.closest\("\[data-copy-slug\]"\)/);
  // …which names what it copied, so this one's toast reads "Note ID copied".
  assert.match(html, /getAttribute\("data-copy-label"\)/);
  assert.match(html, /\(label \|\| "Link"\) \+ " copied"/);
});

test("dashboard: a note reference is escaped, quotes included", () => {
  const html = dashboardLayout(
    dashboardView({
      groups: [
        { slug: 'kb25/a"b', title: "Odd", notes: [note({ id: '"><img src=x>' })] },
      ],
    })
  );
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /data-copy-slug="kb25\/a&quot;b#&quot;&gt;&lt;img src=x&gt;"/);
});

test("dashboard: a positional id is copied with its page, which is what locates it", () => {
  // `@12` counts lines in one body and means nothing on its own; the slug is what
  // makes the pasted reference resolvable.
  const html = dashboardLayout(
    dashboardView({
      groups: [{ slug: "kb25/deploy", title: "Deploy", notes: [note({ id: "@12" })] }],
    })
  );
  assert.match(html, /data-copy-slug="kb25\/deploy#@12"/);
});

test("dashboard: note text and quotes are escaped, never trusted as markup", () => {
  const html = dashboardLayout(
    dashboardView({
      groups: [
        {
          slug: "kb25/deploy",
          title: "<script>t</script>",
          notes: [
            note({ text: "<script>alert(1)</script>", quote: "<img src=x onerror=1>" }),
          ],
        },
      ],
    })
  );
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test("dashboard: a page's location reads as section titles, not slug segments", () => {
  const html = dashboardLayout(
    dashboardView({
      titles: new Map([
        ["kb25", "KB25"],
        ["kb25/runbooks", "Runbooks"],
        ["kb25/runbooks/deep", "Deep Dives"],
        ["kb25/runbooks/deep/deploy", "Deploy"],
      ]),
      groups: [
        { slug: "kb25/runbooks/deep/deploy", title: "Deploy", notes: [note()] },
      ],
    })
  );
  // The space is implied and the leaf is already the heading beside it.
  assert.match(html, /class="task-crumb">Runbooks \/ Deep Dives</);
  assert.doesNotMatch(html, /task-crumb">kb25/);
});

test("dashboard: an untitled section falls back to its slug segment", () => {
  const html = dashboardLayout(
    dashboardView({
      titles: new Map([["kb25", "KB25"]]),
      groups: [{ slug: "kb25/runbooks/deploy", title: "Deploy", notes: [note()] }],
    })
  );
  assert.match(html, /class="task-crumb">runbooks</);
});

test("dashboard: a page at the space root gets no location line at all", () => {
  const html = dashboardLayout(
    dashboardView({ groups: [{ slug: "kb25/deploy", title: "Deploy", notes: [note()] }] })
  );
  // The stylesheet still carries the rule — it is the span that must be absent.
  assert.doesNotMatch(html, /class="task-crumb"/);
});

test("dashboard: the counts are pluralized against what they count", () => {
  const one = dashboardLayout(
    dashboardView({
      summary: { total: 1, pages: 1, oldestAt: "", newestAt: "" },
    })
  );
  assert.match(one, /<span class="stat-label">open task<\/span>/);
  assert.match(one, /<span class="stat-label">page<\/span>/);

  const many = dashboardLayout(dashboardView());
  assert.match(many, /<span class="stat-label">open tasks<\/span>/);
  assert.match(many, /<span class="stat-label">pages<\/span>/);
});

test("dashboard: an empty space says so instead of showing a bare heading", () => {
  const html = dashboardLayout(
    dashboardView({ groups: [], summary: { total: 0, pages: 0, oldestAt: "", newestAt: "" } })
  );
  assert.match(html, /No task notes in <strong>KB25<\/strong>/);
  // The oldest-age card has nothing to report, and says nothing rather than "0".
  assert.match(html, /<span class="stat-value">—<\/span>/);
});

test("dashboard: a task with no message reads as a bare mark, not a blank row", () => {
  const html = dashboardLayout(
    dashboardView({
      groups: [
        { slug: "kb25/deploy", title: "Deploy", notes: [note({ text: "" })] },
      ],
    })
  );
  assert.match(html, /No message — just marked\./);
});

test("dashboard: the page's own notes payload and script stay off it", () => {
  // canEdit:false, so there is nothing to annotate here and NOTES_SCRIPT — which
  // would find no article of notes — is not shipped.
  const html = dashboardLayout(dashboardView());
  assert.doesNotMatch(html, /id="kb25-notes"/);
});

test("dashboard: a #note-<id> fragment scrolls to that note and opens it", () => {
  const html = layout(pageView());
  assert.match(html, /location\.hash \|\| ""\)\.replace\(\/\^#note-\/, ""\)/);
  assert.match(html, /anchor\.scrollIntoView\(\{ block: "center" \}\)/);
  assert.match(html, /openPopover\(anchor, \[id\]\)/);
  assert.match(html, /window\.addEventListener\("hashchange", focusFromHash\)/);
  // Ids are compared by splitting the attribute, not with a ~= selector that an
  // `@<line>` id would break.
  assert.doesNotMatch(html, /data-kb25-notes~=/);
});

// --- space instructions -----------------------------------------------------

function editView(over: Partial<EditView> = {}): EditView {
  return {
    siteTitle: "KB",
    spaces: [{ key: "kb25", title: "KB25", archived: false }],
    spaceKey: "kb25",
    tree: [],
    activeSlug: "kb25/notes",
    titles: new Map([["kb25/notes", "Notes"]]),
    title: "Notes",
    raw: "---\ntitle: Notes\n---\n# Notes\n",
    ...over,
  };
}

test("space instructions: the corner link appears only inside a space", () => {
  const inSpace = dashboardLayout(dashboardView());
  assert.match(inSpace, /class="instructions-button" href="\/_instructions\?space=kb25"/);

  // No active space (the archive browser, a 404) — nothing to point at.
  const noSpace = dashboardLayout(dashboardView({ spaceKey: "" }));
  assert.doesNotMatch(noSpace, /href="\/_instructions/);
});

test("space instructions: the space key is URL-encoded in the link", () => {
  const html = dashboardLayout(dashboardView({ spaceKey: "a b&c" }));
  assert.match(html, /href="\/_instructions\?space=a%20b%26c"/);
  assert.doesNotMatch(html, /space=a b&c/);
});

test("space instructions: an ordinary edit page gets no hint and no counter", () => {
  const html = editLayout(editView());
  // Anchor on the markup, not the bare class: the inlined stylesheet always
  // carries the `.instructions-hint` rule, so a class-name match false-positives.
  assert.doesNotMatch(html, /class="instructions-hint"/);
  assert.doesNotMatch(html, /data-instructions-count/);
  // The slug-rename field is the normal affordance.
  assert.match(html, /<input id="slug" name="slug"/);
  // The whole file, header included, is edited and posted.
  assert.match(html, /<textarea id="markdown" name="markdown" spellcheck="false">\n---\ntitle: Notes\n---\n# Notes\n<\/textarea>/);
});

test("space instructions: the instructions editor swaps slug rename for a counter", () => {
  const html = editLayout(
    editView({
      activeSlug: "kb25/_instructions",
      title: "KB25 instructions",
      instructions: { cap: 2000, spaceTitle: "KB25" },
    })
  );

  assert.match(html, /class="instructions-hint"/);
  assert.match(html, /data-instructions-count/);
  assert.match(html, /<span data-instructions-cap>2000<\/span>/);
  // Renaming this file would break the mechanism that finds it.
  assert.doesNotMatch(html, /<input id="slug" name="slug"/);
  // It still posts to the ordinary editor endpoint, but only the text: the
  // header is kept as it is on disk.
  assert.match(html, /action="\/_edit\/kb25\/_instructions"/);
  assert.match(html, /<textarea id="markdown" name="body" spellcheck="false">/);
});

test("space instructions: the counter script ships only on that editor", () => {
  const plain = editLayout(editView());
  assert.doesNotMatch(plain, /data-instructions-cap/);

  const html = editLayout(
    editView({
      activeSlug: "kb25/_instructions",
      instructions: { cap: 2000, spaceTitle: "KB25" },
    })
  );
  // The editor holds only the body, which is what is delivered to the LLM and
  // measured against the cap.
  assert.match(html, /const chars = area\.value\.trim\(\)\.length;/);
  assert.match(html, /area\.addEventListener\("input", render\)/);
});

test("space instructions: the space title is escaped in the hint", () => {
  const html = editLayout(
    editView({
      activeSlug: "kb25/_instructions",
      instructions: { cap: 2000, spaceTitle: '<img src=x onerror=alert(1)>' },
    })
  );
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;img src=x/);
});

test("space instructions: the hint states it is hidden and LLM-read-only", () => {
  const html = editLayout(
    editView({
      activeSlug: "kb25/_instructions",
      instructions: { cap: 2000, spaceTitle: "KB25" },
    })
  );
  assert.match(html, /hidden from the sidebar and from search/);
  assert.match(html, /the LLM cannot edit it/);
  // The freshness promise is the thing a reader most needs to trust.
  assert.match(html, /no restart needed/);
});

/**
 * Every inline script must at least parse.
 *
 * The client-side code under views/ lives inside template literals and never
 * executes under `npm test`, so a lone `\n` in a regex or comment silently
 * collapses into a real newline and breaks the whole script — with no test, no
 * typecheck error, and no server-side symptom. Parsing each emitted script is
 * the cheapest guard that catches it.
 */
const MERMAID_PAGE = '<p>Before.</p>\n<pre class="mermaid">flowchart LR\n  A --&gt; B</pre>\n';
const WIDGET_PAGE =
  '<figure class="widget"><iframe class="widget-frame" src="/_embed/kb25/_assets/w.html" title="W" sandbox="allow-scripts" loading="lazy"></iframe><figcaption>W</figcaption></figure>\n';

test("a page with a widget gets the script that sizes and themes it; one without does not", () => {
  assert.match(layout(pageView({ contentHtml: WIDGET_PAGE })), /window\.__widgetsForPrint = /);
  assert.doesNotMatch(layout(pageView()), /__widgetsForPrint = /);
});

test("a selection dragged across a page passes over a widget: its frame can't be selected or tinted", () => {
  const html = layout(pageView({ contentHtml: WIDGET_PAGE }));
  assert.match(html, /\.prose \.widget-frame\{[^}]*user-select:none; -webkit-user-select:none/);
  assert.match(html, /\.prose \.widget-frame::selection\{background:transparent\}/);
  assert.doesNotMatch(html, /figcaption\{[^}]*user-select/);
});

test("a widget's frame is hidden until its widget arrives, so a dark page never shows it white", () => {
  const html = layout(pageView({ contentHtml: WIDGET_PAGE }));
  assert.match(html, /\.prose \.widget-frame:not\(\.is-loaded\)\{visibility:hidden\}/);
  assert.match(html, /frame\.classList\.add\("is-loaded"\)/);
});

test("feedback #33: a page with a diagram gets the viewer that opens it large", () => {
  const html = layout(pageView({ contentHtml: MERMAID_PAGE }));
  assert.match(html, /<template data-diagram-expand-template><button type="button" class="diagram-expand" data-diagram-expand aria-label="Expand diagram" title="Expand diagram"><svg /);
  assert.match(html, /<dialog class="diagram-viewer" data-diagram-viewer tabindex="-1" aria-label="Diagram">/);
  assert.match(html, /<button type="button" class="diagram-tool diagram-level" data-diagram-fit title="Fit to the window \(0\)">100%<\/button>/);
  assert.match(html, /<div class="diagram-viewer-stage" data-diagram-stage><div class="diagram-viewer-canvas" data-diagram-canvas><\/div><\/div>/);
  // It frames the diagrams before Mermaid draws into them.
  assert.ok(html.indexOf("data-diagram-viewer") < html.indexOf('<script src="/_vendor/mermaid/mermaid.min.js">'));

  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes('document.querySelector("[data-diagram-viewer]")'));
  assert.ok(script);
  // The button sits beside the <pre>, which Mermaid empties on a theme change.
  assert.match(script, /frame\.className = "mermaid-frame";\s*pre\.before\(frame\);\s*frame\.append\(pre, template\.content\.firstElementChild\.cloneNode\(true\)\);/);
  // A copy at the diagram's own size, fitted to the window.
  assert.match(script, /const copy = svg\.cloneNode\(true\);/);
  assert.match(script, /viewer\.showModal\(\);\s*\/\/[^\n]*\n\s*viewer\.focus\(\);\s*if \(isImage\) hug\(\);\s*fit\(\);/);
  // Scrolling, a pinch from either engine, and a drag are all its own.
  assert.match(script, /stage\.addEventListener\(\s*"wheel",[\s\S]*?event\.preventDefault\(\);[\s\S]*?\{ passive: false \}/);
  for (const name of ["gesturestart", "gesturechange", "gestureend"]) {
    assert.match(script, new RegExp(`stage\\.addEventListener\\("${name}", \\(event\\) => \\{\\s*event\\.preventDefault\\(\\);`), name);
  }
  assert.match(script, /stage\.setPointerCapture\(event\.pointerId\);/);
  assert.match(html, /\.mermaid-frame > pre\.mermaid:not\(\[data-processed\]\) \+ \.diagram-expand\{display:none\}/);

  const plain = layout(pageView());
  assert.doesNotMatch(plain, /data-diagram-viewer/);
  assert.doesNotMatch(plain, /data-diagram-expand-template/);
});

test("feedback #37: the diagram viewer zooms from 30% to 150% and stays on the diagram", () => {
  const { diagramScale, diagramBound } = new Function(
    `${DIAGRAM_MODEL}\nreturn { diagramScale, diagramBound };`
  )() as { diagramScale(level: number): number; diagramBound(at: number, size: number, room: number): number };
  assert.equal(diagramScale(0.05), 0.3);
  assert.equal(diagramScale(0.8), 0.8);
  assert.equal(diagramScale(10), 1.5);

  // A diagram that fits stays wholly in view, 32px clear of either side.
  assert.equal(diagramBound(100, 200, 1000), 100);
  assert.equal(diagramBound(-500, 200, 1000), 32);
  assert.equal(diagramBound(5000, 200, 1000), 768);
  // A bigger one moves until its edge is 32px inside the stage's.
  assert.equal(diagramBound(-300, 2000, 1000), -300);
  assert.equal(diagramBound(500, 2000, 1000), 32);
  assert.equal(diagramBound(-5000, 2000, 1000), -1032);

  const html = layout(pageView({ contentHtml: MERMAID_PAGE }));
  assert.match(html, /const bound = image \? imageBound : diagramBound;\s*x = bound\(x, width \* scale, stage\.clientWidth\);\s*y = bound\(y, height \* scale, stage\.clientHeight\);/);
  assert.match(html, /return image \? imageScale\(next, fits\) : diagramScale\(next\);/);
  assert.match(html, /scale = bounded\(fits\);/);
  assert.match(html, /next = bounded\(next\);/);
});

const IMAGE_PAGE = '<p>Before.</p>\n<p><img src="/kb25/_assets/plot.png" alt="A plot"></p>\n';

test("feedback #79: a page's image opens large in the diagram viewer, to zoom and drag about", () => {
  const html = layout(pageView({ contentHtml: IMAGE_PAGE }));
  assert.match(html, /<dialog class="diagram-viewer" data-diagram-viewer tabindex="-1" aria-label="Diagram">/);
  assert.doesNotMatch(html, /\/_vendor\/mermaid\/mermaid\.min\.js/);

  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes('document.querySelector("[data-diagram-viewer]")'));
  assert.ok(script);
  // The article's images, but not a link's, nor one in a dialog such as the gallery's viewer.
  assert.match(script, /const article = document\.querySelector\("article\.prose"\);/);
  assert.match(script, /for \(const img of article\.querySelectorAll\("img"\)\) \{\s*if \(img\.closest\("a, dialog"\)\) continue;\s*img\.setAttribute\("data-image-open", ""\);\s*img\.tabIndex = 0;/);
  // Opened by a click, or by Enter or Space once focused.
  assert.match(script, /article\.addEventListener\("click", \(event\) => \{\s*if \(opens\(event\.target\)\) openImage\(event\.target\);/);
  assert.match(script, /if \(\(event\.key !== "Enter" && event\.key !== " "\) \|\| !opens\(event\.target\)\) return;/);
  // A copy, shown once it has loaded, at the image's own size in the shape the page draws it.
  assert.match(script, /copy\.addEventListener\("load", \(\) => \{[\s\S]*?const w = img\.naturalWidth \|\| img\.width;\s*const h = img\.width \? \(w \* img\.height\) \/ img\.width : 0;\s*if \(w && h\) show\(copy, w, h, img\.alt \|\| "Image", true\);/);
  assert.match(script, /copy\.draggable = false;\s*copy\.src = img\.currentSrc \|\| img\.src;/);

  // It looks like it opens, and in dark mode the copy gets the light panel the page's image has.
  assert.match(html, /\.prose img\[data-image-open\]\{cursor:zoom-in\}/);
  assert.match(html, /:root\[data-theme="dark"\] :is\(\.prose,\.diagram-viewer-canvas\) img\{background:#f0f3f6/);

  assert.doesNotMatch(layout(pageView()), /data-diagram-viewer/);
});

test("feedback #79: an image opens fitted to the window, and zooms in past it however small it is", () => {
  const { imageScale } = new Function(`${DIAGRAM_MODEL}\nreturn { imageScale };`)() as {
    imageScale(level: number, fits: number): number;
  };
  // A drawing that fits at 215% opens there, and zooms in to 150% of that.
  assert.equal(imageScale(2.15, 2.15), 2.15);
  assert.equal(imageScale(10, 2), 3);
  // A screenshot that fits at 42% zooms in to 150%, as a diagram does.
  assert.equal(imageScale(0.42, 0.42), 0.42);
  assert.equal(imageScale(10, 0.42), 1.5);
  // None zooms out past where it opens.
  assert.equal(imageScale(0.01, 2), 2);
  assert.equal(imageScale(0.3, 0.42), 0.42);
  assert.equal(imageScale(0.01, 0.2), 0.2);
});

test("an image is still until zoomed in, and then moves only within its own edges", () => {
  const { imageBound } = new Function(`${DIAGRAM_MODEL}\nreturn { imageBound };`)() as {
    imageBound(at: number, size: number, room: number): number;
  };
  // One that fits stays in the middle, wherever it is dragged.
  assert.equal(imageBound(0, 900, 1000), 50);
  assert.equal(imageBound(-500, 900, 1000), 50);
  assert.equal(imageBound(500, 1000, 1000), 0);
  // A bigger one moves until its edge meets the stage's, with no empty space past it.
  assert.equal(imageBound(-300, 2000, 1000), -300);
  assert.equal(imageBound(40, 2000, 1000), 0);
  assert.equal(imageBound(-5000, 2000, 1000), -1000);

  const html = layout(pageView({ contentHtml: IMAGE_PAGE }));
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes('document.querySelector("[data-diagram-viewer]")'));
  assert.ok(script);
  assert.match(script, /const bound = image \? imageBound : diagramBound;\s*x = bound\(x, width \* scale, stage\.clientWidth\);\s*y = bound\(y, height \* scale, stage\.clientHeight\);/);
  // Where it can't move, it doesn't look as if it could.
  assert.match(script, /stage\.classList\.toggle\("is-still", image && width \* scale <= stage\.clientWidth && height \* scale <= stage\.clientHeight\);/);
  assert.match(html, /\.diagram-viewer-stage\.is-still\{cursor:default\}/);
});

test("the viewer takes an image's shape, with no zoom level, no hint, and no zooming out", () => {
  const html = layout(pageView({ contentHtml: IMAGE_PAGE }));
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes('document.querySelector("[data-diagram-viewer]")'));
  assert.ok(script);
  // Sized to the image fitted to the window, ROOM clear of each side, and back to the window's size for a diagram.
  assert.match(script, /viewer\.style\.width = "";\s*viewer\.style\.height = "";\s*const box = measure\(\);\s*const head = viewer\.clientHeight - box\.height;\s*viewer\.style\.width = width \* fits \+ ROOM \* 2 \+ "px";\s*viewer\.style\.height = height \* fits \+ ROOM \* 2 \+ head \+ "px";/);
  assert.match(script, /viewer\.classList\.toggle\("is-image", isImage\);\s*viewer\.style\.width = "";\s*viewer\.style\.height = "";/);
  assert.match(script, /viewer\.focus\(\);\s*if \(isImage\) hug\(\);\s*fit\(\);/);
  // The level and the hint are a diagram's alone, and a narrow image leaves room for the buttons; 0 still fits an image.
  assert.match(html, /\.diagram-viewer\.is-image :is\(\.diagram-viewer-hint,\.diagram-level\)\{display:none\}/);
  assert.match(html, /\.diagram-viewer\.is-image\{min-width:min-content\}/);
  assert.match(html, /\.diagram-viewer-tools\{[^}]*margin-left:auto\}/);
  assert.match(script, /else if \(event\.key === "0"\) fit\(\);/);
  // Zoomed or resized back to where it opened, it is in the middle again, and keeps fitting the window.
  assert.match(script, /next = bounded\(next\);\s*\/\/[^\n]*\n\s*if \(image && next <= fits\) return fit\(\);/);
  assert.match(script, /if \(image\) hug\(\);\s*else measure\(\);\s*\/\/[^\n]*\n\s*if \(fitted \|\| \(image && scale <= fits\)\) fit\(\);\s*else draw\(\);/);
  // − and + are dimmed where they would do nothing, for a diagram too, and stay focusable.
  assert.match(script, /zoomOut\.setAttribute\("aria-disabled", String\(bounded\(scale \/ STEP\) >= scale\)\);/);
  assert.match(script, /zoomIn\.setAttribute\("aria-disabled", String\(bounded\(scale \* STEP\) <= scale\)\);/);
  assert.match(html, /\.diagram-tool\[aria-disabled="true"\]\{opacity:\.4; cursor:default\}/);
  assert.match(html, /\.diagram-tool:not\(\[aria-disabled="true"\]\):hover\{/);
});

test("views: every inline script in every layout parses as JavaScript", () => {
  const pages: Array<[string, string]> = [
    ["page", layout(pageView())],
    ["page-toc", layout(pageView({ sections: sections() }))],
    ["page-mermaid", layout(pageView({ contentHtml: MERMAID_PAGE }))],
    ["page-image", layout(pageView({ contentHtml: IMAGE_PAGE }))],
    ["page-widget", layout(pageView({ contentHtml: WIDGET_PAGE }))],
    ["folder", folderLayout({ ...pageView(), children: [] } as unknown as FolderView)],
    ["dashboard", dashboardLayout(dashboardView())],
    ["dashboards", dashboardsLayout(dashboardsView())],
    ["labels", labelsDashboardLayout(labelsView())],
    ["spaces", spacesLayout({ siteTitle: "KB", spaces: [] } as SpacesView)],
    ["edit", editLayout(editView())],
    [
      "edit-instructions",
      editLayout(
        editView({
          activeSlug: "kb25/_instructions",
          instructions: { cap: 2000, spaceTitle: "KB25" },
        })
      ),
    ],
  ];

  for (const [name, html] of pages) {
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    assert.ok(scripts.length > 0, `${name}: expected at least one inline script`);
    for (const [i, src] of scripts.entries()) {
      assert.doesNotThrow(
        () => new Function(src),
        `${name}: inline script #${i} does not parse`
      );
    }
  }
});

// --- section linking ---------------------------------------------------------

test("the rail lists the sections it is given, indented by level", () => {
  const html = layout(pageView({ sections: sections() }));
  assert.match(html, /<aside class="toc" aria-label="On this page">/);
  assert.match(html, /<div class="toc-head">On this page<\/div>/);
  assert.match(html, /<li class="toc-item" data-depth="0"><a href="#first" data-section="first">First<\/a>/);
  assert.match(html, /<li class="toc-item" data-depth="1"><a href="#detail" data-section="detail">Detail<\/a>/);
  assert.match(html, /<li class="toc-item" data-depth="0"><a href="#second" data-section="second">Second<\/a>/);
});

test("the rail sits after the content, not inside it", () => {
  const html = layout(pageView({ sections: sections() }));
  assert.ok(html.indexOf("</main>") < html.indexOf('<aside class="toc"'));
});

test("a page with fewer than two sections gets no rail and no scroll script", () => {
  for (const list of [[], sections([{ level: 2, text: "Only", anchor: "only", line: 0 }])]) {
    const html = layout(pageView({ sections: list }));
    assert.doesNotMatch(html, /class="toc"/);
    assert.doesNotMatch(html, /data-section=/);
  }
});

test("a rail entry escapes its heading text and percent-encodes its href", () => {
  const html = layout(
    pageView({
      sections: sections([
        { level: 2, text: "A & B <script>", anchor: "a-b", line: 0 },
        { level: 2, text: "一句话", anchor: "一句话", line: 4 },
      ]),
    })
  );
  assert.match(html, /<a href="#a-b" data-section="a-b">A &amp; B &lt;script&gt;<\/a>/);
  // The href has to be encoded to resolve; data-section stays raw because the
  // script looks the heading up by id.
  assert.match(html, /<a href="#%E4%B8%80%E5%8F%A5%E8%AF%9D" data-section="一句话">/);
});

test("the scroll spy looks headings up by id, never by selector", () => {
  // 1249 headings in this KB start with a digit, and `#1-setup` is not a valid
  // CSS selector — querySelector would throw rather than miss.
  const html = layout(pageView({ sections: sections() }));
  assert.match(html, /document\.getElementById\(/);
  assert.doesNotMatch(html, /querySelector\("#"/);
});

test("the scroll spy's probe line clears the scroll margin by a pixel", () => {
  // A jump to #section scrolls to the heading's offset minus its 28px margin and
  // the browser snaps that to a whole pixel, so a heading on a fractional offset
  // settles a fraction *below* 28 — measured at 27.5–28.5 across one page's
  // headings. Probing at exactly 28 hands the highlight to the section above the
  // one the reader just clicked, on roughly half of them.
  const html = layout(pageView({ sections: sections() }));
  assert.match(html, /const line = pad \+ 28 \+ 1;/);
  // With tabs open the jump also clears their strip, which is the root's
  // scroll-padding, so the line moves down by as much.
  assert.match(html, /const pad = parseFloat\(getComputedStyle\(document\.documentElement\)\.scrollPaddingTop\) \|\| 0;/);
  assert.match(html, /html\.has-tabs\{scroll-padding-top:var\(--tabs-h\)\}/);
});

test("issue #9: the Add note button waits for a drag-selection to end", () => {
  const html = layout(pageView({ notes: [] }));
  // Shown mid-drag, the pointer crossing it selected to the end of the page.
  assert.match(html, /document\.addEventListener\("selectionchange", \(\) => \{\n\s*if \(!dragging\) offerSelection\(\);/);
  assert.match(html, /document\.addEventListener\("mouseup", \(\) => \{\n\s*if \(!dragging\) return;\n\s*dragging = false;\n\s*offerSelection\(\);/);
});

test("feedback #116: a selection offers Add to chat beside Add note, on a page with the chat", () => {
  const html = layout(pageView({ notes: [] }));
  const script = html.slice(html.indexOf("function showAddButton(anchor)"));
  // One pill, which keeps the selection alive across a press on either half.
  assert.match(script, /addButton = document\.createElement\("div"\);\s*addButton\.className = "note-add";/);
  assert.match(script, /note\.textContent = "Add note";\s*note\.addEventListener\("click", \(\) => openComposer\(anchor\)\);/);
  // The chat takes the selection as it stands, so the pill only asks it to.
  assert.match(script, /if \(document\.querySelector\("\[data-chat\]"\)\) \{\s*const chat = document\.createElement\("button"\);/);
  assert.match(script, /chat\.textContent = "Add to chat";/);
  assert.match(script, /document\.dispatchEvent\(new CustomEvent\("kb25:add-to-chat"\)\);\s*hideAddButton\(\);/);
  assert.match(html, /\.note-add button \+ button\{border-left:1px solid var\(--line\)\}/);
});

test("pages are dark until the reader picks a theme", () => {
  const html = layout(pageView());
  assert.match(html, /return s === "light" \|\| s === "dark" \? s : "dark";/);
  // The OS setting no longer decides it; only the saved choice does.
  assert.doesNotMatch(html.slice(0, html.indexOf("</head>")), /systemDark/);
});

test("feedback #129: a page Back puts back wears the theme picked since, not the one it was left in", () => {
  const head = layout(pageView()).split("</head>")[0];
  const script = [...head.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('"kb:theme"'));
  assert.ok(script, "the theme script is in <head>");
  const store = new Map<string, string>([["kb:theme", "dark"]]);
  const root = { dataset: {} as Record<string, string> };
  const listeners = new Map<string, (event: { persisted: boolean }) => void>();
  let drawn = 0;
  const window = {
    __renderMermaid: () => (drawn += 1),
    addEventListener: (type: string, fn: (event: { persisted: boolean }) => void) => listeners.set(type, fn),
  };
  const document = { documentElement: root, addEventListener: () => {} };
  const localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  new Function("window", "document", "localStorage", script)(window, document, localStorage);
  assert.equal(root.dataset.theme, "dark");
  drawn = 0;
  // Switched to light on another page, then Back.
  store.set("kb:theme", "light");
  listeners.get("pageshow")?.({ persisted: false });
  assert.equal(root.dataset.theme, "dark", "a page that loads has worn the theme already");
  listeners.get("pageshow")?.({ persisted: true });
  assert.equal(root.dataset.theme, "light");
  assert.equal(drawn, 1, "its diagrams are drawn again in it");
  // Put back in the theme it already wears, it draws nothing again.
  listeners.get("pageshow")?.({ persisted: true });
  assert.equal(drawn, 1);
});

/** Runs the <head> theme script on a page with what `saved` holds in localStorage. */
function themeRig(saved: Record<string, string>) {
  const head = layout(pageView()).split("</head>")[0];
  const script = [...head.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('"kb:theme"'));
  assert.ok(script, "the theme script is in <head>");
  const store = new Map(Object.entries(saved));
  const root = { dataset: {} as Record<string, string> };
  const onDocument = new Map<string, (event: { target: unknown }) => void>();
  const onWindow = new Map<string, (event: { persisted: boolean }) => void>();
  new Function("window", "document", "localStorage", script)(
    { addEventListener: (type: string, fn: (event: { persisted: boolean }) => void) => onWindow.set(type, fn) },
    { documentElement: root, addEventListener: (type: string, fn: (event: { target: unknown }) => void) => onDocument.set(type, fn) },
    { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
  );
  const pick = (value: string, kind = "[data-theme-color]") =>
    onDocument.get("change")?.({ target: { value, matches: (selector: string) => selector === kind } });
  return { store, root, pick, back: () => onWindow.get("pageshow")?.({ persisted: true }) };
}

test("theme color: blue until the reader picks another, which is saved and worn at once", () => {
  const rig = themeRig({});
  assert.equal(rig.root.dataset.color, "blue");
  rig.pick("pink");
  assert.equal(rig.root.dataset.color, "pink");
  assert.equal(rig.store.get("kb:color"), "pink");
  assert.equal(rig.root.dataset.theme, "dark", "light or dark is a choice of its own");
  rig.pick("light", "[data-theme-choice]");
  assert.deepEqual({ ...rig.root.dataset }, { theme: "light", color: "pink" });
  assert.equal(rig.store.get("kb:theme"), "light");
  assert.equal(themeRig({ "kb:color": "green" }).root.dataset.color, "green");
  assert.equal(themeRig({ "kb:color": "mauve" }).root.dataset.color, "blue", "a color crescent doesn't have");
});

test("theme color: a page Back puts back wears the color picked since", () => {
  const rig = themeRig({ "kb:color": "sky" });
  rig.store.set("kb:color", "orange");
  rig.back();
  assert.equal(rig.root.dataset.color, "orange");
});

test("theme color: the gear offers light, dark and every color, and each color has a rule for both", () => {
  const html = layout(pageView());
  const menu = /<details class="settings-menu"[\s\S]*?<\/details>/.exec(html)?.[0] ?? "";
  assert.deepEqual([...menu.matchAll(/type="radio" name="theme" value="(\w+)"/g)].map((m) => m[1]), ["light", "dark"]);
  assert.deepEqual([...menu.matchAll(/type="radio" name="theme-color" value="(\w+)"/g)].map((m) => m[1]), THEME_COLORS);
  for (const color of THEME_COLORS) {
    const rule = new RegExp(`\\[data-color="${color}"\\]\\{([^}]*)\\}`).exec(html)?.[1] ?? "";
    assert.ok(rule.includes(`--light-accent:${accentOf(color, "light").accent};`), color);
    assert.ok(rule.includes(`--dark-accent:${accentOf(color, "dark").accent};`), color);
  }
  // The theme blocks name no color themselves, or it would outlast the choice.
  assert.match(html, /--accent:var\(--light-accent\); --on-accent:#fff;/);
  assert.match(html, /--accent:var\(--dark-accent\); --on-accent:#0d1117;/);
});

test("theme color: links in a page's text stay blue; those of the app's own views take the color", () => {
  const html = layout(pageView());
  assert.match(html, /--on-accent:#fff; --link:#2563eb;/);
  assert.match(html, /--on-accent:#0d1117; --link:#4493f8;/);
  assert.match(html, /\n:where\(\.prose\) a\{color:var\(--link\)\}\n:where\(\.dash,\.gallery\) a\{color:var\(--accent\)\}/);
  assert.match(html, /\.wikilink\{border-bottom:1px dotted var\(--link\)\}/);
});

test("theme color: every accent is readable on the page, on its own tint and under a button's label", () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (high + 0.05) / (low + 0.05);
  };
  for (const color of THEME_COLORS) {
    for (const theme of ["light", "dark"] as const) {
      const { accent, active } = accentOf(color, theme);
      // The page and a primary button's label are the same color in each theme.
      assert.ok(contrast(accent, theme === "light" ? "#ffffff" : "#0d1117") >= 4.5, `${theme} ${color} on the page`);
      // Blue, as it always was, is a hair under 4.5 here.
      assert.ok(contrast(accent, active) >= 4.45, `${theme} ${color} on its tint`);
    }
  }
});

test("headings get a scroll margin, and smooth scrolling stays off", () => {
  const html = layout(pageView());
  assert.match(html, /\.prose :is\(h1,h2,h3,h4,h5,h6\)\{scroll-margin-top:28px\}/);
  // Smooth scrolling would make scrollIntoView async, and NOTES_SCRIPT places a
  // popover against the rect the anchor lands at immediately afterwards.
  assert.doesNotMatch(html, /scroll-behavior/);
});

test("the section glyph is drawn by CSS so it stays out of the heading text", () => {
  assert.match(layout(pageView()), /\.section-link::before\{content:"#"\}/);
});

const SECTION_HTML = '<h2 id="usage">Usage<a class="section-link" href="#usage"></a></h2>';

/** An element of the page SECTION_FLASH_SCRIPT runs on. */
class FlashElement {
  parent: FlashElement | null = null;
  readonly classes = new Set<string>();
  readonly classList = {
    add: (name: string) => void this.classes.add(name),
    remove: (...names: string[]) => names.forEach((name) => this.classes.delete(name)),
  };
  constructor(
    readonly tagName: string,
    readonly id = "",
    public href = "",
    public target = ""
  ) {}
  get offsetWidth() {
    return 600;
  }
  in(parent: FlashElement) {
    this.parent = parent;
    return this;
  }
  contains(other: FlashElement | null) {
    for (let el = other; el; el = el.parent) if (el === this) return true;
    return false;
  }
  closest(selector: string) {
    assert.equal(selector, "a[href]");
    for (let el: FlashElement | null = this; el; el = el.parent) if (el.tagName === "A") return el;
    return null;
  }
}

/**
 * SECTION_FLASH_SCRIPT on /kb25/notes, opened at `hash` by a navigation of
 * type `nav`. The article holds an h2 `usage` with its own `#`, an h3 with a
 * Chinese anchor and a paragraph `intro`; an h2 `outside` is elsewhere on the
 * page.
 */
function flashRig(options: { hash?: string; nav?: string } = {}) {
  const html = layout(pageView({ contentHtml: SECTION_HTML }));
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes("is-flashed"));
  assert.ok(script, "a page with sections carries the flash script");

  const article = new FlashElement("ARTICLE");
  const usage = new FlashElement("H2", "usage").in(article);
  const chinese = new FlashElement("H3", "一句话").in(article);
  const intro = new FlashElement("P", "intro").in(article);
  const outside = new FlashElement("H2", "outside");
  const own = new FlashElement("A", "", "http://localhost:4000/kb25/notes#usage").in(usage);
  const byId = new Map([usage, chinese, intro, outside].map((el) => [el.id, el]));
  let onClick: ((event: object) => void) | null = null;
  const doc = {
    querySelector: (selector: string) => (selector === "article.prose" ? article : null),
    getElementById: (id: string) => byId.get(id) ?? null,
    addEventListener: (type: string, fn: (event: object) => void) => {
      if (type === "click") onClick = fn;
    },
  };

  let now = 0;
  let nextTimer = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  const win = {
    setTimeout: (run: () => void, ms: number) => {
      timers.set(nextTimer, { at: now + ms, run });
      return nextTimer++;
    },
    clearTimeout: (id: number) => void timers.delete(id),
  };
  const location = new URL(`http://localhost:4000/kb25/notes${options.hash ?? ""}`);
  const performance = { getEntriesByType: () => [{ type: options.nav ?? "navigate" }] };
  new Function("window", "document", "location", "performance", script)(win, doc, location, performance);

  return {
    usage,
    chinese,
    intro,
    outside,
    own,
    /** A link elsewhere on the page — the rail, the body — to `href`. */
    link: (href: string, target = "") => new FlashElement("A", "", new URL(href, location).href, target),
    click(link: FlashElement, init: object = {}) {
      assert.ok(onClick, "the script listens for clicks");
      onClick({ button: 0, shiftKey: false, altKey: false, metaKey: false, target: link, ...init });
    },
    tick(ms: number) {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at > now) continue;
        timers.delete(id);
        timer.run();
      }
    },
    lit: (el: FlashElement) => el.classes.has("is-flashed"),
  };
}

test("feedback #64: a link to a section lights its heading for two seconds", () => {
  const rig = flashRig();
  rig.click(rig.link("#usage"));
  assert.ok(rig.lit(rig.usage), "a rail entry lights the heading it leads to");
  rig.tick(1999);
  assert.ok(rig.lit(rig.usage));
  rig.tick(1);
  assert.ok(!rig.lit(rig.usage), "and it goes out after two seconds");

  // The address names that section by now, so the click changes no hash; it
  // still lights it, and one inside the two seconds starts them over.
  rig.click(rig.link("#usage"));
  rig.tick(1500);
  rig.click(rig.link("#usage"));
  rig.tick(1500);
  assert.ok(rig.lit(rig.usage), "a second click starts the two seconds over");
  rig.tick(500);
  assert.ok(!rig.lit(rig.usage));

  // A link spelled with the page's own path is a link into it too, and a
  // non-ASCII anchor comes percent-encoded.
  rig.click(rig.link(`/kb25/notes#${encodeURIComponent("一句话")}`));
  assert.ok(rig.lit(rig.chinese));
  // A Cmd-click on one stays on this page (TABS_SCRIPT), so it lights as well.
  rig.click(rig.link("#usage"), { metaKey: true });
  assert.ok(rig.lit(rig.usage));
});

test("feedback #64: only a heading of this page, reached by a plain click, lights", () => {
  const rig = flashRig();
  rig.click(rig.own);
  assert.ok(!rig.lit(rig.usage), "a heading's own # copies its link and leaves it alone");
  rig.click(rig.link("#intro"));
  assert.ok(!rig.lit(rig.intro), "an anchor that is no heading");
  rig.click(rig.link("#outside"));
  assert.ok(!rig.lit(rig.outside), "a heading outside the page's text");
  rig.click(rig.link("/kb25/other#usage"));
  rig.click(rig.link("#usage"), { shiftKey: true });
  rig.click(rig.link("#usage", "_blank"));
  rig.click(rig.link("#usage"), { button: 1 });
  assert.ok(!rig.lit(rig.usage), "another page, or a link opened elsewhere");
});

test("feedback #64: a page opened by a link to one of its sections lights it", () => {
  assert.ok(flashRig({ hash: "#usage" }).usage.classes.has("is-flashed"));
  const chinese = flashRig({ hash: `#${encodeURIComponent("一句话")}` }).chinese;
  assert.ok(chinese.classes.has("is-flashed"), "a non-ASCII anchor");
  // A reload shows what it showed, and Back puts the reader where they were.
  assert.ok(!flashRig({ hash: "#usage", nav: "reload" }).usage.classes.has("is-flashed"));
  assert.ok(!flashRig({ hash: "#usage", nav: "back_forward" }).usage.classes.has("is-flashed"));
});

test("feedback #64: the flash script ships only with headings to light", () => {
  assert.doesNotMatch(layout(pageView()), /is-flashed"/);
  const html = layout(pageView({ contentHtml: SECTION_HTML }));
  assert.match(html, /classList\.add\("is-flashed"\)/);
  assert.match(html, /\.is-flashed\{[^}]*animation:section-flash 2s/);
});

test("feedback #72: a heading lights up in the green its # turns when clicked", () => {
  const html = layout(pageView({ contentHtml: SECTION_HTML }));
  assert.match(html, /\.section-link\.copied\{[^}]*color:var\(--success-fg\)/);
  assert.match(html, /@keyframes section-flash\{\s*15%,65%\{color:var\(--success-fg\);/);
  assert.match(html, /\.is-flashed\{animation:none; color:var\(--success-fg\)\}/);
  assert.doesNotMatch(html, /--section-flash:/);
});

test("a real element id wins over the note-fragment handler", () => {
  const html = layout(pageView({ notes: [] }));
  assert.match(html, /if \(location\.hash\.length > 1 && document\.getElementById\(location\.hash\.slice\(1\)\)\) return;/);
});

test("the copy handler moves the address bar for a fragment control", () => {
  const html = layout(pageView());
  assert.match(html, /if \(href && href\.charAt\(0\) === "#"\) location\.hash = href\.slice\(1\);/);
});

test("Help documents section linking and the pin syntax", () => {
  const html = layout(pageView());
  assert.match(html, /Linking to a section/);
  assert.match(html, /\{#my-anchor\}/);
});

test("views: the corner holds its tools, and no Log out, since there is no sign-in", () => {
  const html = spacesLayout({ siteTitle: "KB", spaces: [] } as SpacesView);
  assert.match(html, /class="session-corner"/);
  assert.match(html, /data-help-open/);
  assert.match(html, /data-settings-menu/);
  assert.doesNotMatch(html, /\/_logout|Log out/);
});

test("views: every page with the corner carries a hidden update card that asks /_update", () => {
  for (const html of [
    spacesLayout({ siteTitle: "KB", spaces: [] } as SpacesView),
    layout(pageView()),
  ]) {
    assert.match(html, /<div class="update-card" data-update role="status" aria-live="polite" hidden><\/div>/);
    assert.match(html, /fetch\("\/_update"/);
    assert.doesNotMatch(html, /\.innerHTML\s*=\s*s\./, "server text never goes in as HTML");
  }
});

test("views: after an update the card says so from the server's record, and closing it tells the server", () => {
  const html = layout(pageView());
  const script = html.slice(html.indexOf('const card = document.querySelector("[data-update]")'));
  assert.match(script, /if \(s\.updated\) return updated\(s\);/);
  assert.match(script, /"crescent is updated to " \+ u\.to/);
  assert.match(script, /"What's new in " \+ u\.to/);
  assert.match(script, /notes\.href = u\.notesUrl;/);
  assert.match(script, /u\.messages\.map\(\(m\) => el\("p", "update-text update-message", label\(m\)\)\)/);
  assert.match(script, /fetch\("\/_update\/seen", \{ method: "POST" \}\)/);
  // The page that ran the update no longer carries it across the reload: the
  // desktop window is closed before the new version answers, so it never could.
  assert.doesNotMatch(script, /localStorage\.setItem\("kb25\.update\.done"|store\.set\(DONE/);
  assert.match(html, /\.update-message\{color:var\(--fg\); white-space:pre-line\}/);
});

test("views: every page with the corner can ask about usage statistics, and Help can change the answer", () => {
  for (const html of [
    spacesLayout({ siteTitle: "KB", spaces: [] } as SpacesView),
    layout(pageView()),
  ]) {
    assert.match(html, /<div class="update-card" data-telemetry role="region" aria-label="Usage statistics" hidden><\/div>/);
    assert.match(html, /<dialog class="help-dialog" data-telemetry-dialog/);
    assert.match(html, /<section class="help-section" data-telemetry-settings hidden>/);
    const script = html.slice(html.indexOf('const card = document.querySelector("[data-telemetry]")'));
    assert.match(script, /fetch\("\/_telemetry", \{ headers:/);
    assert.match(script, /if \(s\.choice === null\) ask\(\);/);
    // Both answers look alike, and the card names where to change it.
    assert.match(script, /button\("Send statistics", "button secondary", answer\("yes"\)\)/);
    assert.match(script, /button\("Don't send", "button secondary", answer\("no"\)\)/);
    assert.match(script, /You can change this anytime in Help\./);
    assert.doesNotMatch(script, /innerHTML/, "server text never goes in as HTML");
  }
});

function gateView(overrides: Partial<UpdateGateView> = {}): UpdateGateView {
  return {
    siteTitle: "KB",
    current: "0.15.1",
    latest: "0.16.0",
    notesUrl: "https://example.test/releases/tag/v0.16.0",
    logFile: "/kb25/update.log",
    instance: "server-1",
    updating: false,
    ...overrides,
  };
}

test("feedback #21: the update gate's only way on is installing, then the app opens on the new version", () => {
  const html = updateGateLayout(gateView());
  assert.match(html, /<h1 data-gate-title>Update crescent to 0\.16\.0<\/h1>/);
  assert.match(html, /<button type="button" class="button primary" data-gate-install>Install update<\/button>/);
  assert.match(html, /href="https:\/\/example\.test\/releases\/tag\/v0\.16\.0" target="_blank"/);
  // Nothing on the page leads to the app until the script lets it.
  const body = html.slice(html.indexOf("<body"), html.indexOf("<script>", html.indexOf("<body")));
  assert.doesNotMatch(body, /href="\/"/);
  assert.doesNotMatch(html, /class="session-corner"/);
  assert.doesNotMatch(html, /data-updating/);
  const script = html.slice(html.lastIndexOf("<script>"));
  assert.match(script, /fetch\("\/_update", \{ method: "POST" \}\)/);
  assert.match(script, /now\.current !== current/);
  assert.match(script, /now\.instance !== instance/, "a server back on the old version means it failed");
  assert.match(script, /location\.replace\("\/"\)/);
  assert.doesNotMatch(script, /kb25\.update\.done/, "the server says the update is done, not the gate");
  // A failed update lets the person in on this version.
  assert.match(script, /"Continue with " \+ current/);
  assert.doesNotMatch(script, /\.innerHTML/, "server text never goes in as HTML");
});

test("feedback #21: the update gate escapes what the server says, and follows an update already running", () => {
  const html = updateGateLayout(gateView({ logFile: '/a "b" <c>/update.log', updating: true }));
  assert.match(html, /data-log="\/a &quot;b&quot; &lt;c&gt;\/update\.log"/);
  assert.match(html, / data-updating>/);
});

test("views: every page with the corner offers feedback, through /_feedback", () => {
  for (const html of [
    spacesLayout({ siteTitle: "KB", spaces: [] } as SpacesView),
    layout(pageView()),
  ]) {
    assert.match(html, /<button type="button" class="feedback-button" data-feedback-open aria-label="Send feedback"/);
    const script = html.slice(html.indexOf('<script type="module">'));
    assert.match(script, /import \{ mountFeedback \} from "\/_vendor\/feedback\/widget\/index\.js"/);
    assert.match(script, /app: "kb25"/);
    assert.match(script, /button: false/, "the corner's own button opens it");
    assert.match(script, /fetch\("\/_feedback"/);
    assert.match(script, /label: "Diagnostic logs",\s*recommended: true,/);
    assert.doesNotMatch(script, /checked: true/, "the logs go only when ticked");
    assert.doesNotMatch(html, /<dialog class="feedback-dialog"/, "the package draws the dialog now");
  }
});

/** SWIPE_SCRIPT, as every view's <head> carries it. */
function swipeScript(): string {
  const html = layout(pageView());
  const head = html.slice(0, html.indexOf("</head>"));
  const script = [...head.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes("window.kbWindow"));
  assert.ok(script, "the swipe script is in <head>");
  return script;
}

/**
 * Runs SWIPE_SCRIPT against a stand-in window: a clock moved by hand, a page
 * that scrolls sideways only where `scrollable` says, and a history that
 * records where it was sent.
 */
function swipeRig(shell: unknown) {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  const listeners = new Map<string, (event: object) => void>();
  const went: string[] = [];
  class FakeElement {
    parentElement: FakeElement | null = null;
    scrollWidth = 100;
    clientWidth = 100;
    scrollLeft = 0;
    closest() {
      return null;
    }
  }
  const root = new FakeElement();
  const page = new FakeElement();
  page.parentElement = root;
  const wide = new FakeElement();
  wide.parentElement = page;
  wide.scrollWidth = 400;
  const style: Record<string, string> = {};
  const win = {
    kbWindow: shell,
    setTimeout(run: () => void, ms: number) {
      timers.set(nextId, { at: now + ms, run });
      return nextId++;
    },
    clearTimeout(id: number) {
      timers.delete(id);
    },
    addEventListener(type: string, fn: (event: object) => void) {
      listeners.set(type, fn);
    },
  };
  const doc = {
    documentElement: { style },
    scrollingElement: root,
    querySelector: () => null,
  };
  const history = { back: () => went.push("back"), forward: () => went.push("forward") };
  new Function(
    "window", "document", "history", "Element", "HTMLInputElement", "HTMLTextAreaElement", "getComputedStyle",
    swipeScript()
  )(win, doc, history, FakeElement, class {}, class {}, (el: FakeElement) => ({ overflowX: el === wide ? "auto" : "visible" }));

  const tick = (ms: number) => {
    now += ms;
    for (const [id, timer] of [...timers]) {
      if (timer.at <= now) {
        timers.delete(id);
        timer.run();
      }
    }
  };
  /** Wheel events 16 ms apart, each moving (dx, dy) by one of `moves`. */
  const swipe = (moves: [number, number][], over: FakeElement = page, inverted = true) => {
    for (const [dx, dy] of moves) {
      listeners.get("wheel")?.({ deltaX: dx, deltaY: dy, timeStamp: now, target: over, ctrlKey: false, defaultPrevented: false, webkitDirectionInvertedFromDevice: inverted });
      tick(16);
    }
  };
  /** One run of wheel events, 16 ms apart, each moving (dx, dy). */
  const run = (count: number, dx: number, dy: number, over: FakeElement = page, inverted = true) =>
    swipe(Array.from({ length: count }, () => [dx, dy] as [number, number]), over, inverted);
  /** Time spent in the back/forward cache, where no timer runs. */
  const away = (ms: number) => {
    now += ms;
  };
  return { went, style, wide, tick, run, swipe, away, listeners };
}

/** Momentum from `speed`, slowing as a trackpad's does, for `count` events. */
function coast(speed: number, count: number): [number, number][] {
  return Array.from({ length: count }, (_, i) => [Math.round(speed * 0.94 ** i), 0] as [number, number]);
}

/** A swipe from a standstill, as a trackpad sends one (feedback #65): fingers right, for Back. */
const SET_OFF: [number, number][] = [[-5, 0], [-16, 2], [-53, 2], [-93, 2], [-95, -1], [-146, 0]];
const fingersLeft = (moves: [number, number][]) => moves.map(([dx, dy]) => [-dx, dy] as [number, number]);

test("feedback #26, #27: in the window, a sideways swipe goes back or forward at once, once", () => {
  const rig = swipeRig({ swipe: true });
  assert.equal(rig.style.overscrollBehaviorX, "none", "the root no longer bounces sideways");
  rig.tick(300);
  // Natural scrolling: fingers to the right scroll left, and go back.
  rig.run(30, -8, 0);
  assert.deepEqual(rig.went, ["back"], "once, however long the run goes on");
  rig.tick(300);
  rig.run(30, 8, 0);
  assert.deepEqual(rig.went, ["back", "forward"]);
  // Without natural scrolling the same fingers scroll the other way.
  rig.tick(300);
  rig.run(30, 8, 0, undefined, false);
  assert.deepEqual(rig.went, ["back", "forward", "back"]);
});

test("feedback #26, #27: a scroll, a short swipe or one over something wide goes nowhere", () => {
  const rig = swipeRig({ swipe: true });
  rig.tick(300);
  rig.run(30, -3, 10);
  rig.tick(300);
  rig.run(3, -8, 0);
  rig.tick(300);
  // A code block at its left edge scrolls right, rather than going forward.
  rig.run(30, 8, 0, rig.wide);
  assert.deepEqual(rig.went, []);
  // At its left edge it cannot scroll left, so that way still goes back.
  rig.tick(300);
  rig.run(30, -8, 0, rig.wide);
  assert.deepEqual(rig.went, ["back"]);
});

test("feedback #26, #27: a page opening on the tail of a swipe waits for it to end", () => {
  const rig = swipeRig({ swipe: true });
  rig.run(40, -8, 0);
  assert.deepEqual(rig.went, []);
  rig.tick(300);
  rig.run(30, -8, 0);
  assert.deepEqual(rig.went, ["back"]);
});

test("feedback #65: a swipe made on the momentum of the one before goes at once, either way", () => {
  // The page opened on a swipe back, whose momentum runs on; the fingers
  // come down, stopping it, and swipe back again.
  const rig = swipeRig({ swipe: true });
  rig.swipe(coast(-130, 12));
  rig.tick(40);
  rig.swipe(SET_OFF);
  assert.deepEqual(rig.went, ["back"]);
  // The page that opens, put back from the cache on the momentum of that
  // one, goes forward the same way.
  rig.listeners.get("pageshow")?.({ persisted: true });
  rig.swipe(coast(-150, 20));
  rig.tick(40);
  rig.swipe(fingersLeft(SET_OFF));
  assert.deepEqual(rig.went, ["back", "forward"]);
});

test("feedback #65: momentum goes nowhere, held up by a busy page or put back from the cache", () => {
  // A busy page holds the events back, then has them all at once.
  const rig = swipeRig({ swipe: true });
  rig.swipe(coast(-130, 10));
  rig.tick(40);
  rig.swipe([[-200, 0], ...coast(-65, 30)]);
  assert.deepEqual(rig.went, []);
  // A page left on a swipe and put back later, on the momentum of another,
  // measures that momentum by nothing it saw before it went.
  const left = swipeRig({ swipe: true });
  left.tick(300);
  left.swipe(SET_OFF);
  assert.deepEqual(left.went, ["back"]);
  left.away(2000);
  left.listeners.get("pageshow")?.({ persisted: true });
  left.swipe(coast(-60, 20));
  assert.deepEqual(left.went, ["back"]);
});

test("feedback #26, #27: only crescent's window, swiping with two fingers, gets the swipe", () => {
  for (const shell of [undefined, { swipe: false }]) {
    const rig = swipeRig(shell);
    assert.equal(rig.listeners.size, 0);
    assert.equal(rig.style.overscrollBehaviorX, undefined);
  }
  const html = layout(pageView());
  const head = html.slice(0, html.indexOf("</head>"));
  assert.match(head, /const shell = window\.kbWindow;\s*if \(!shell \|\| !shell\.swipe\) return;/);
  // Nor over a dialog, the feedback dialog's shadow root included.
  assert.match(swipeScript(), /document\.querySelector\("dialog\[open\]"\) \|\| \(over && over\.closest\("dialog, feedback-widget"\)\)/);
});

test("feedback #25: the dialog waits for what the server adds, so it opens whole", () => {
  const html = layout(pageView());
  const script = html.slice(html.indexOf('<script type="module">'));
  // Asked for before the click, as the pointer or the focus comes.
  assert.match(script, /button\.addEventListener\("pointerenter", \(\) => void info\(\)\);/);
  assert.match(script, /button\.addEventListener\("focus", \(\) => void info\(\)\);/);
  // Opened once it is in, or after a moment whatever happens.
  assert.match(script, /await Promise\.race\(\[info\(\), new Promise\(\(resolve\) => setTimeout\(resolve, WAIT\)\)\]\);\s*feedback\.open\(\);/);
  assert.match(script, /const WAIT = 400;/);
  // One request answers the wait and the dialog's own load.
  assert.match(script, /pending \?\?= fetch\("\/_feedback"/);
});

/** Render with a launcher-started server's views, then put the default back. */
function asDesktop<T>(render: () => T): T {
  configureViews({ desktop: true });
  try {
    return render();
  } finally {
    configureViews({ desktop: false });
  }
}

test("views: a server started from a terminal offers no Quit", () => {
  for (const html of [
    spacesLayout({ siteTitle: "KB", spaces: [] } as SpacesView),
    layout(pageView()),
  ]) {
    assert.doesNotMatch(html, /data-quit-open/);
    assert.doesNotMatch(html, /data-quit-dialog/);
    assert.doesNotMatch(html, /\/_quit/);
  }
});

/** Render with a change feed at `cursor`, then put the default back. */
function following<T>(cursor: string, render: () => T): T {
  configureViews({ desktop: false, changeCursor: () => cursor });
  try {
    return render();
  } finally {
    configureViews({ desktop: false });
  }
}

test("views: a page follows the change feed from the cursor it was rendered at", () => {
  const html = following("feed1234.7", () => layout(pageView()));
  assert.match(
    html,
    /<div class="update-card" data-changes data-cursor="feed1234\.7" data-space="kb25" data-slug="kb25\/notes" role="status" aria-live="polite" hidden><\/div>/
  );
  assert.match(html, /new EventSource\("\/_changes\?since=" \+ encodeURIComponent\(cursor\)\)/);
  // The spaces list follows every space; the folder and diff views follow theirs.
  assert.match(following("f.0", () => spacesLayout(spacesView())), /data-changes data-cursor="f\.0" data-space="" data-slug=""/);
  assert.match(following("f.0", () => folderLayout(folderView())), /data-changes data-cursor="f\.0"/);
});

test("views: the editor never reloads over unsaved edits, and no feed means no follower", () => {
  assert.doesNotMatch(following("f.0", () => editLayout(editView())), /data-changes|\/_changes/);
  assert.doesNotMatch(layout(pageView()), /data-changes|\/_changes/);
});

test("views: a chat turn ending tells the change follower it may reload", () => {
  const html = following("f.0", () => layout(pageView()));
  assert.match(html, /document\.dispatchEvent\(new Event\("kb25:chat-idle"\)\)/);
  assert.match(html, /document\.addEventListener\("kb25:chat-idle", apply\)/);
});

/** What the change follower looks at on a page: a dialog, a text field, or a host with a shadow root. */
interface FakeNode {
  tag: "dialog" | "textarea" | "div";
  open?: boolean;
  value?: string;
  shown?: boolean;
  shadowRoot?: FakeTree;
}

/** A document or a shadow root holding `nodes`, answering the queries busy() makes of it. */
class FakeTree {
  constructor(readonly nodes: FakeNode[]) {}
  querySelectorAll(selector: string): unknown[] {
    if (selector === "*") return this.nodes;
    if (selector === "dialog[open]") return this.nodes.filter((n) => n.tag === "dialog" && n.open);
    if (selector.startsWith("textarea,")) {
      return this.nodes
        .filter((n) => n.tag === "textarea")
        .map((n) => ({ value: n.value ?? "", defaultValue: "", getClientRects: () => (n.shown ? [{}] : []) }));
    }
    return [];
  }
  querySelector(selector: string): unknown {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

/**
 * Runs CHANGES_SCRIPT on a page holding `nodes`, sends it a change to the open
 * page, and says what it did: reloaded, or offered the reload on its card.
 */
function changeArrives(nodes: FakeNode[]): "reloaded" | "offered" | "nothing" {
  const html = following("f.0", () => layout(pageView()));
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes("/_changes"));
  assert.ok(script, "the page carries the change follower");
  const card = { dataset: { space: "kb25", slug: "kb25/notes", cursor: "f.0" }, hidden: true, replaceChildren() {} };
  const tree = new FakeTree(nodes);
  const doc = {
    hidden: false,
    querySelector: (selector: string) => (selector === "[data-changes]" ? card : tree.querySelector(selector)),
    querySelectorAll: (selector: string) => tree.querySelectorAll(selector),
    addEventListener() {},
    createElement: () => ({ append() {}, addEventListener() {} }),
  };
  let feed: { onmessage?: (event: object) => void } = {};
  class FakeEventSource {
    onmessage?: (event: object) => void;
    constructor() {
      feed = this;
    }
    close() {}
  }
  let reloaded = false;
  new Function("window", "document", "EventSource", "location", script)(
    { EventSource: FakeEventSource, getSelection: () => null },
    doc,
    FakeEventSource,
    { reload: () => { reloaded = true; } }
  );
  feed.onmessage?.({ lastEventId: "f.1", data: JSON.stringify({ slugs: ["kb25/notes"] }) });
  return reloaded ? "reloaded" : card.hidden ? "nothing" : "offered";
}

/** The feedback widget: its dialog and message box, in the shadow root it keeps them in. */
function feedbackWidget(open: boolean, message = ""): FakeNode {
  return { tag: "div", shadowRoot: new FakeTree([{ tag: "dialog", open }, { tag: "textarea", value: message, shown: open }]) };
}

test("views: a page change waits behind the feedback dialog instead of reloading over it", () => {
  assert.equal(changeArrives([]), "reloaded");
  assert.equal(changeArrives([{ tag: "dialog", open: true }]), "offered");
  // The widget's dialog sits in a shadow root, where the page's own query can't see it (feedback #40).
  assert.equal(changeArrives([feedbackWidget(true, "The sidebar jumps when")]), "offered");
  assert.equal(changeArrives([feedbackWidget(true)]), "offered");
  // Closed, it keeps its draft out of sight, which counts for nothing, as a closed dialog's fields do.
  assert.equal(changeArrives([feedbackWidget(false, "The sidebar jumps when")]), "reloaded");
  // Text typed in a field in a shadow root nested in another holds the reload too.
  const nested: FakeNode = {
    tag: "div",
    shadowRoot: new FakeTree([{ tag: "div", shadowRoot: new FakeTree([{ tag: "textarea", value: "half a thought", shown: true }]) }]),
  };
  assert.equal(changeArrives([nested]), "offered");
});

test("views: a launcher-started server's corner offers Quit, behind a confirmation", () => {
  for (const html of asDesktop(() => [
    spacesLayout({ siteTitle: "KB", spaces: [] } as SpacesView),
    layout(pageView()),
  ])) {
    assert.match(html, /<button type="button" class="quit-button" data-quit-open aria-label="Quit crescent"/);
    assert.match(html, /<dialog class="help-dialog" data-quit-dialog tabindex="-1">/);
    assert.match(html, /data-quit-confirm/);
    assert.match(html, /fetch\("\/_quit", \{ method: "POST" \}\)/);
  }
});

test("views: every page of a launcher-started server hears that KB25 quit", () => {
  for (const html of asDesktop(() => [
    spacesLayout({ siteTitle: "KB", spaces: [] } as SpacesView),
    layout(pageView()),
  ])) {
    const head = html.slice(0, html.indexOf("</head>"));
    assert.match(head, /channel\.addEventListener\("message", \(event\) => \{ if \(event\.data === "quit"\) showQuit\(\); \}\)/);
    // Nothing reports tabs open any more: KB25's window decides when it quits.
    assert.doesNotMatch(head, /_presence|navigator\.locks/);
  }
});

// --- find on the page (feedback #44) ----------------------------------------

interface FindFold {
  text: string;
  from: number[];
  to: number[];
}

interface FindModel {
  findFold(text: string): FindFold;
  findQuery(raw: string): string;
  findIn(fold: FindFold, query: string): [number, number][];
}

/** FIND_MODEL's functions, run the way the page runs them. */
function findModel(): FindModel {
  return new Function(`${FIND_MODEL}\nreturn { findFold, findQuery, findIn };`)() as FindModel;
}

/** What a query finds in some text, as the stretches of the text it covers. */
function found(text: string, raw: string): string[] {
  const { findFold, findQuery, findIn } = findModel();
  return findIn(findFold(text), findQuery(raw)).map(([start, end]) => text.slice(start, end));
}

test("find ignores case and accents, and covers the text as written", () => {
  assert.deepEqual(found("Práce a PRACE a prace", "prace"), ["Práce", "PRACE", "prace"]);
  assert.deepEqual(found("Žluťoučký kůň", "zlutoucky kun"), ["Žluťoučký kůň"]);
  // An accent typed is dropped too, as in a browser's find.
  assert.deepEqual(found("prace", "práce"), ["prace"]);
});

test("find keeps a decomposed accent with its letter", () => {
  // é written as e and U+0301: the match takes the accent along.
  assert.deepEqual(found("café au lait", "cafe"), ["café"]);
});

test("find takes a run of white space for one space", () => {
  assert.deepEqual(found("one\n  two", "one two"), ["one\n  two"]);
  assert.deepEqual(found("one two", "one   two"), ["one two"]);
});

test("find matches typed quotes and dashes with the typographer's", () => {
  assert.deepEqual(found("don’t say “yes” – ever", `don't say "yes" - ever`), ["don’t say “yes” – ever"]);
  assert.deepEqual(found("„Ano“", '"ano"'), ["„Ano“"]);
});

test("find finds nothing for an empty or blank query", () => {
  assert.deepEqual(found("some text", ""), []);
  assert.deepEqual(found("some text", "   "), []);
});

test("find counts each match once, left to right", () => {
  assert.deepEqual(found("aaaa", "aa"), ["aa", "aa"]);
  assert.equal(found("ab ab ab", "ab").length, 3);
});

test("find maps characters outside the basic plane back whole", () => {
  assert.deepEqual(found("a 😀 b 😀", "😀 b"), ["😀 b"]);
});

test("a page carries the find bar, hidden until it is asked for", () => {
  const html = layout(pageView());
  assert.match(html, /<div class="find-bar" data-find role="search" aria-label="Find on this page" hidden>/);
  assert.match(html, /CSS\.highlights\.set\("kb25-find", all\);/);
  assert.match(html, /window\.kb25Find = /);
});

test("find reads the page's title, text and rail, not the sidebar or controls", () => {
  const html = layout(pageView({ sections: sections() }));
  assert.match(html, /const SCOPE = "\.page-head h1, article\.prose, \.toc-list";/);
  assert.match(html, /const SKIP = "button, input, textarea, select, script, style, template, svg, \.mermaid, \.katex-mathml, \.is-tabbed > \.tabs-panel > \.tabs-label";/);
});

test("find leaves Ctrl+F to a Mac's text fields", () => {
  assert.match(layout(pageView()), /const held = \(mac \? event\.metaKey : event\.ctrlKey\) && !event\.altKey;/);
});

/** An element as FIND_SCRIPT's Esc sees one: its tag, its type, and whether a dialog holds it. */
class FindElement {
  hidden = false;
  disabled = false;
  textContent = "";
  value = "";
  isContentEditable = false;
  readonly listeners = new Map<string, (event: FindKey) => void>();
  readonly classList = { add: () => {}, remove: () => {}, toggle: () => {} };
  constructor(readonly tag = "div", readonly type = "", readonly inDialog = false) {}
  addEventListener(type: string, fn: (event: FindKey) => void): void {
    this.listeners.set(type, fn);
  }
  querySelector(): FindElement {
    return new FindElement();
  }
  contains(): boolean {
    return false;
  }
  focus(): void {}
  select(): void {}
  blur(): void {}
  matches(selector: string): boolean {
    return selector.split(", ").includes(this.tag);
  }
  closest(selector: string): FindElement | null {
    return this.matches(selector) || (this.inDialog && selector.split(", ").includes("dialog")) ? this : null;
  }
}

interface FindKey {
  key: string;
  isComposing: boolean;
  defaultPrevented: boolean;
  composedPath(): FindElement[];
  preventDefault(): void;
  stopPropagation(): void;
}

/**
 * A page's FIND_SCRIPT run on fakes: its bar, a way to open it, and Esc pressed
 * at an element. `hash` is the address's fragment as the page loads.
 */
function findPage(hash = "") {
  const script = [...layout(pageView()).matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes("window.kb25Find = "));
  assert.ok(script, "the page carries the find script");
  const bar = new FindElement();
  // Hidden until opened, as FIND_BAR draws it.
  bar.hidden = true;
  const input = new FindElement("input", "text");
  bar.querySelector = (selector?: string) => (selector === "[data-find-input]" ? input : new FindElement());
  const location = { hash, pathname: "/kb25/page", search: "" };
  const replaced: string[] = [];
  const history = {
    state: null,
    replaceState(_state: unknown, _title: string, url: string) {
      replaced.push(url);
      location.hash = "";
    },
  };
  const modal = { open: false };
  const windowListeners = new Map<string, (event: FindKey) => void>();
  const win: Record<string, unknown> = {
    CSS: { highlights: new Map() },
    getSelection: () => null,
    setTimeout: () => 0,
    addEventListener: (type: string, fn: (event: FindKey) => void) => windowListeners.set(type, fn),
  };
  const doc = {
    documentElement: new FindElement("html"),
    body: new FindElement("body"),
    activeElement: null,
    querySelector: (selector: string) =>
      selector === "[data-find]" ? bar : selector === "dialog:modal" && modal.open ? new FindElement("dialog") : null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    readyState: "complete",
  };
  class Highlight {
    priority = 0;
    add(): void {}
    clear(): void {}
  }
  new Function(
    "window",
    "document",
    "CSS",
    "Highlight",
    "navigator",
    "MutationObserver",
    "sessionStorage",
    "Element",
    "location",
    "history",
    script
  )(
    win,
    doc,
    win.CSS,
    Highlight,
    { platform: "MacIntel" },
    class {
      observe(): void {}
    },
    { getItem: () => "", setItem: () => {} },
    FindElement,
    location,
    history
  );
  const key = (): FindKey => ({
    key: "Escape",
    isComposing: false,
    defaultPrevented: false,
    composedPath: () => [],
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {},
  });
  return {
    bar,
    input,
    location,
    replaced,
    modal,
    open: () => (win.kb25Find as (action: string) => boolean)("open"),
    /** Esc pressed at an element, after what listens before the window has had it. */
    escAt(at: FindElement, takenBefore = false): FindKey {
      const event = { ...key(), composedPath: () => [at] };
      if (takenBefore) event.preventDefault();
      windowListeners.get("keydown")!(event);
      return event;
    },
    escInBar(): void {
      bar.listeners.get("keydown")!(key());
    },
  };
}

test("feedback #114: Esc closes the find bar from the page, not only from the bar", () => {
  const page = findPage();
  page.open();
  assert.equal(page.bar.hidden, false);
  const event = page.escAt(new FindElement("p"));
  assert.equal(page.bar.hidden, true);
  assert.equal(event.defaultPrevented, true);
  // A button or a checkbox has no Esc of its own.
  for (const at of [new FindElement("button"), new FindElement("input", "checkbox")]) {
    page.open();
    page.escAt(at);
    assert.equal(page.bar.hidden, true, at.tag);
  }
  page.open();
  page.escInBar();
  assert.equal(page.bar.hidden, true);
  // A closed bar leaves Esc to the rest of the page.
  assert.equal(page.escAt(new FindElement("p")).defaultPrevented, false);
});

test("feedback #114: Esc leaves the find bar open where it is another's", () => {
  const page = findPage();
  page.open();
  // The chat drawer or a note closed on it first.
  page.escAt(new FindElement("p"), true);
  // A text field keeps its own Esc.
  page.escAt(new FindElement("textarea"));
  page.escAt(new FindElement("input", "text"));
  // A dialog is over the page: one of crescent's, or the feedback dialog in its shadow root.
  page.escAt(new FindElement("button", "", true));
  page.modal.open = true;
  page.escAt(new FindElement("p"));
  assert.equal(page.bar.hidden, false);
});

test("feedback #114: the chat drawer and a note keep the Esc that closes them from the find bar", () => {
  const html = layout(pageView());
  assert.match(html, /if \(event\.key !== "Escape"\) return;\s*\/\/[^\n]*\n\s*event\.preventDefault\(\);\s*if \(!history\.hidden\)/);
  assert.match(html, /if \(popover \|\| composer\) event\.preventDefault\(\);\s*closePopover\(\);/);
});

test("Earlier chats: Delete all asks first, in its place, and only its confirm button deletes", () => {
  const html = layout(pageView());
  assert.match(html, /if \(deletable > 1\) rows\.push\(deleteAllFoot\(deletable, deletable < threads\.length\)\);/);
  assert.match(html, /const ask = el\("button", "chat-history-delete-all", "Delete all chats"\);/);
  assert.match(
    html,
    /const confirm = el\("button", "button danger", "Delete all"\);\s*confirm\.type = "button";\s*confirm\.addEventListener\("click", async \(\) => \{\s*cancel\.disabled = confirm\.disabled = true;\s*await fetch\("\/_chat\/threads\/delete-all", \{ method: "POST" \}\)/
  );
  assert.equal(html.match(/\/_chat\/threads\/delete-all/g)?.length, 1);
});

test("a page opened from a search result opens the find bar on what was searched for", () => {
  const page = findPage("#find=spin%20%C3%A9tat");
  assert.equal(page.bar.hidden, false);
  assert.equal(page.input.value, "spin état");
  // The fragment comes off at once, so a reload or a copied link is the page itself.
  assert.deepEqual(page.replaced, ["/kb25/page"]);
  assert.equal(page.location.hash, "");

  // Nothing searched for: the fragment still goes, and the bar stays shut.
  const empty = findPage("#find=");
  assert.equal(empty.bar.hidden, true);
  assert.deepEqual(empty.replaced, ["/kb25/page"]);

  // Words the sidebar found apart are tried one at a time (a backslash lost
  // in the template would split on the letter s).
  assert.match(layout(pageView()), /wanted\.split\(\/\\s\+\/\)/);

  // A section link, or none, is not the find bar's.
  for (const hash of ["", "#measurement", "#note-n1"]) {
    const other = findPage(hash);
    assert.equal(other.bar.hidden, true, hash);
    assert.deepEqual(other.replaced, [], hash);
  }
});

test("findHash sends what was searched for, trimmed and encoded", () => {
  assert.equal(findHash(" spin up "), "#find=spin%20up");
  assert.equal(findHash("a&b #c"), "#find=a%26b%20%23c");
});

test("views with no page to read leave Cmd/Ctrl+F alone", () => {
  for (const html of [folderLayout(folderView()), editLayout(editView())]) {
    assert.doesNotMatch(html, /data-find/);
    assert.doesNotMatch(html, /kb25Find/);
  }
});

// --- labels ---------------------------------------------------------------

test("labels: labelsHref carries the space, every label and the query, encoded", () => {
  assert.equal(labelsHref("kb25"), "/_dashboard/labels?space=kb25");
  assert.equal(
    labelsHref("kb25", ["Needs review", "a&b"], "deploy x"),
    "/_dashboard/labels?space=kb25&label=Needs+review&label=a%26b&q=deploy+x"
  );
});

test("labels: every theme block defines every swatch", () => {
  const html = labelsDashboardLayout(labelsView());
  for (const color of ["gray", "red", "brown"]) {
    // Light, dark, the OS's dark, the always-dark chat drawer, and print.
    assert.equal(html.match(new RegExp(`--label-${color}-bg:`, "g"))?.length, 5, color);
    assert.match(html, new RegExp(`\\[data-label-color="${color}"\\]\\{--lc-bg:var\\(--label-${color}-bg\\)`));
  }
});

test("labels view: one GET form, a checkbox per known label, the selection ticked", () => {
  const html = labelsDashboardLayout(labelsView());
  assert.match(html, /<form class="label-filter" method="get" action="\/_dashboard\/labels" data-label-filter>/);
  assert.match(html, /<input type="hidden" name="space" value="kb25" \/>/);
  // Ticked case-insensitively: the URL said "draft", the palette says "Draft".
  assert.match(html, /name="label" value="Draft" checked \/>/);
  assert.match(html, /name="label" value="Needs review" \/>/);
  assert.match(html, /name="label" value="Legacy" \/>/);
  assert.match(html, /<span class="label-count">2<\/span>/);
  assert.match(html, /<input type="search" name="q" value=""/);
  assert.match(html, /<a class="label-clear" href="\/_dashboard\/labels\?space=kb25">Clear<\/a>/);
});

test("labels view: no Clear link when nothing is filtered", () => {
  const html = labelsDashboardLayout(labelsView({ selected: [], query: "" }));
  assert.doesNotMatch(html, /label-clear"/);
});

test("labels view: a chip takes its palette colour; an orphan is grey and dashed", () => {
  const html = labelsDashboardLayout(labelsView());
  assert.match(html, /<span class="label-chip" data-label-color="yellow">Draft<\/span>/);
  assert.match(
    html,
    /<span class="label-chip is-orphan" data-label-color="gray" title="Not in this space's label palette">Legacy<\/span>/
  );
});

test("labels view: each result links to its page, places it, and links its chips", () => {
  const html = labelsDashboardLayout(labelsView());
  assert.match(html, /<a class="label-result-title" href="\/kb25\/ops\/deploy">Deploy<\/a>/);
  assert.match(html, /<p class="task-crumb">Operations<\/p>/);
  assert.match(
    html,
    /<a class="label-chip" data-label-color="yellow" href="\/_dashboard\/labels\?space=kb25&amp;label=Draft">Draft<\/a>/
  );
  assert.match(html, /<p class="label-result-text">How we ship\.<\/p>/);
  assert.match(html, /<p class="label-results-count">1 page<\/p>/);
});

test("labels view: label names, query and result text are escaped", () => {
  const html = labelsDashboardLayout(
    labelsView({
      known: [{ name: "<i>x</i>", color: "gray", defined: false, count: 1 }],
      selected: [],
      query: '"><script>',
      results: [{ slug: "kb25/a", title: "<b>A</b>", labels: ["<i>x</i>"], text: "<img>" }],
    })
  );
  assert.doesNotMatch(html, /<i>x<\/i>|<b>A<\/b>|<img>|"><script>/);
  assert.match(html, /value="&quot;&gt;&lt;script&gt;"/);
});

test("labels view: each empty state says why it is empty", () => {
  const none = labelsDashboardLayout(labelsView({ known: [], selected: [], results: [] }));
  assert.match(none, /No labels in <strong>KB25<\/strong> yet/);
  assert.doesNotMatch(none, /data-label-filter>/);

  const filtered = labelsDashboardLayout(labelsView({ results: [] }));
  assert.match(filtered, /No pages carry all of the selected labels\./);

  const searched = labelsDashboardLayout(labelsView({ results: [], query: "zzz" }));
  assert.match(searched, /No pages match “zzz” with these labels\./);

  const unlabelled = labelsDashboardLayout(labelsView({ results: [], selected: [] }));
  assert.match(unlabelled, /No pages carry a label yet\./);
});

test("labels view: ticking a label submits the form, and the page links back to the hub", () => {
  const html = labelsDashboardLayout(labelsView());
  assert.match(html, /form\.requestSubmit\(\)/);
  assert.match(html, /<a class="dash-back" href="\/_dashboard\?space=kb25">← Dashboards<\/a>/);
  assert.match(html, /<title>KB25 · Labels · KB<\/title>/);
});

/** The sidebar's <nav class="tree">, where the rows live. */
function sidebarTree(html: string): string {
  return html.match(/<nav class="tree">[\s\S]*?<\/nav>/)?.[0] ?? "";
}

test("labels: sidebar rows carry no label dots, while the rest of the label UI stays", () => {
  const html = layout(
    pageView({
      activeSlug: "kb25/deploy",
      labels: ["Draft"],
      tree: [node({ slug: "kb25/deploy", title: "Deploy", labels: ["Draft", "Legacy"] })],
      labelSet: [{ name: "Draft", color: "yellow" }],
    })
  );
  const tree = sidebarTree(html);
  assert.doesNotMatch(tree, /label-dot|tree-label-dots|Labels: /);
  // The row's ⋯ menu still opens the label dialog with the page's labels…
  assert.match(tree, /data-label-open data-label-slug="kb25\/deploy"[^>]*data-label-current="\[&quot;Draft&quot;,&quot;Legacy&quot;\]"/);
  // …the page header still shows them as chips, and search still filters by them.
  assert.match(html, /class="label-chip[^"]*" data-label-color="yellow"/);
  assert.match(html, /data-search-labels="[^"]*Draft/);
});

test("fresh: a page nobody has opened shows a glowing dot after its title", () => {
  const html = layout(
    pageView({ tree: [node({ slug: "kb25/a", title: "A", fresh: true }), node({ slug: "kb25/b", title: "B" })] })
  );
  const rows = sidebarTree(html).match(/<div class="tree-row">[\s\S]*?<details class="tree-menu">/g) ?? [];
  assert.equal(rows.length, 2);
  assert.match(rows[0], /A<\/a><span class="tree-fresh" role="img" aria-label="New, not opened yet" title="[^"]+"><\/span><details/);
  assert.doesNotMatch(rows[1], /tree-fresh/);
  // Still exactly one marker glyph at the head of the row.
  assert.equal([...rows[0].matchAll(/class="(tree-toggle|tree-toggle-spacer|tree-page-dot)"/g)].length, 1);
  // A steady glow: no animation anywhere on it.
  assert.match(html, /\.tree-fresh\{background:var\(--accent\); box-shadow:0 0 6px 1px var\(--fresh-glow\)\}/);
  assert.doesNotMatch(html, /\.tree-fresh[^{]*\{[^}]*animation/);
});

test("fresh: a group hiding a fresh page shows a ring, drawn only while it is shut", () => {
  const html = layout(
    pageView({
      activeSlug: "kb25/notes",
      tree: [
        node({
          slug: "kb25/research",
          title: "Research",
          isSection: true,
          children: [
            node({
              slug: "kb25/research/topics",
              title: "Topics",
              isSection: true,
              children: [node({ slug: "kb25/research/topics/new", title: "New", fresh: true })],
            }),
          ],
        }),
        node({
          slug: "kb25/ideas",
          title: "Ideas",
          isSection: true,
          fresh: true,
          children: [node({ slug: "kb25/ideas/one", title: "One", fresh: true })],
        }),
        node({ slug: "kb25/notes", title: "Notes" }),
      ],
    })
  );
  const row = (slug: string) =>
    html.match(new RegExp(`<li data-tree-slug="${slug.replace(/\//g, "\\/")}"[^>]*><div class="tree-row">[\\s\\S]*?<details`))?.[0] ?? "";
  // Every ancestor of the fresh page carries the ring, however deep.
  assert.match(row("kb25/research"), /<span class="tree-fresh-within" role="img" aria-label="Contains new pages"/);
  assert.match(row("kb25/research/topics"), /tree-fresh-within/);
  assert.match(row("kb25/research/topics/new"), /class="tree-fresh"/);
  // A fresh group shows its own dot, never the ring as well.
  assert.match(row("kb25/ideas"), /class="tree-fresh"/);
  assert.doesNotMatch(row("kb25/ideas"), /tree-fresh-within/);
  assert.doesNotMatch(row("kb25/notes"), /tree-fresh/);
  // CSS, not script, hides the ring once its group is open.
  assert.match(html, /\.tree-fresh-within\{display:none;/);
  assert.match(html, /\.tree li\.collapsed > \.tree-row > \.tree-fresh-within\{display:block\}/);
});

test("unread: an opened page's ⋯ menu offers to mark it unread", () => {
  const html = layout(
    pageView({
      activeSlug: "kb25/open",
      tree: [
        node({ slug: "kb25/open", title: "Open", id: "id-open" }),
        node({ slug: "kb25/new", title: "New", id: "id-new", fresh: true }),
        node({ slug: "kb25/box", title: "Box", id: "id-box", isSection: true, isFolder: true }),
        node({ slug: "kb25/old", title: "Old" }),
      ],
    })
  );
  const menu = (slug: string) =>
    sidebarTree(html).match(new RegExp(`<li data-tree-slug="${slug.replace(/\//g, "\\/")}"[^>]*>[\\s\\S]*?</details>`))?.[0] ?? "";
  // Beside Copy link, before the items that take the page away.
  assert.match(
    menu("kb25/open"),
    /data-copy-slug="kb25\/open">Copy link<\/button>\s*<button type="button" data-mark-unread="kb25\/open">Mark as unread<\/button>\s*<form method="post" action="\/_archive/
  );
  // A page already showing its dot is unread as it is; a folder is never new,
  // and a page without an id cannot be tracked.
  assert.doesNotMatch(menu("kb25/new"), /data-mark-unread/);
  assert.doesNotMatch(menu("kb25/box"), /data-mark-unread/);
  assert.doesNotMatch(menu("kb25/old"), /data-mark-unread/);
});

test("unread: the sidebar draws the dot back itself, and keeps it over a reload", () => {
  const html = layout(pageView({ tree: [node({ slug: "kb25/notes", title: "Notes", id: "id-notes" })] }));
  const aside = html.match(/<aside class="sidebar">[\s\S]*?<\/aside>/)?.[0] ?? "";
  const script = aside.match(/<script>([^<]*kb:kept-unread[^<]*)<\/script>/)?.[1] ?? "";
  assert.ok(script, "the script runs inside the sidebar, before the tree first paints");
  assert.ok(aside.indexOf(script) < aside.indexOf('id="kb-sidebar-placed"'));
  assert.match(script, /fetch\("\/_unread\/" \+ slug\.split\("\/"\)\.map\(encodeURIComponent\)\.join\("\/"\), \{\s*method: "POST",/);
  // The marks it draws are the ones the server draws.
  assert.match(script, /const MARK = \{"className":"tree-fresh","label":"New, not opened yet","title":"New — this page has not been opened yet"\};/);
  assert.match(script, /const WITHIN = \{"className":"tree-fresh-within","label":"Contains new pages",/);
  // Only the open page is handed on, and only to a reload of this same view.
  assert.match(script, /if \(!isOpen\(li\)\) return;\s*try \{\s*sessionStorage\.setItem\(KEPT_KEY, JSON\.stringify\(\{ url: location\.href, slug \}\)\);/);
  assert.match(script, /if \(!kept \|\| kept\.url !== location\.href \|\| !nav \|\| nav\.type !== "reload"\) \{\s*kept = null;\s*sessionStorage\.removeItem\(KEPT_KEY\);/);
});

test("fresh: the archive's list of pages never shows the mark", () => {
  const html = archiveLayout(archiveView());
  const content = html.match(/<article class="prose">[\s\S]*?<\/article>/)?.[0] ?? "";
  assert.doesNotMatch(content, /tree-fresh/);
});

test("labels: the page header shows its labels as chips linking to the Labels view", () => {
  const html = layout(
    pageView({
      labels: ["Draft", "Needs review"],
      labelSet: [{ name: "Draft", color: "yellow" }, { name: "Needs review", color: "orange" }],
      tags: ["ops"],
    })
  );
  assert.match(
    html,
    /<div class="meta"><div class="page-labels"><span class="label-chips"><a class="label-chip" data-label-color="yellow" href="\/_dashboard\/labels\?space=kb25&amp;label=Draft">Draft<\/a><a class="label-chip" data-label-color="orange" href="\/_dashboard\/labels\?space=kb25&amp;label=Needs\+review">Needs review<\/a><\/span><\/div><div class="tags">/
  );
});

test("labels: a page without labels has no label row in its header", () => {
  const html = layout(pageView({ tags: ["ops"] }));
  assert.doesNotMatch(html, /class="page-labels"/);
});

test("labels: every sidebar-drawing layout passes the palette to the tree", () => {
  const tree = [node({ slug: "kb25/a", title: "A", labels: ["Draft"] })];
  const labelSet = [{ name: "Draft", color: "red" as const }];
  const dot = /<span class="label-dot" data-label-color="red">/;
  assert.match(layout(pageView({ tree, labelSet })), dot);
  assert.match(folderLayout({ ...pageView({ tree, labelSet }), children: [] } as unknown as FolderView), dot);
  assert.match(editLayout(editView({ tree, labelSet })), dot);
  assert.match(dashboardLayout(dashboardView({ tree, labelSet })), dot);
  assert.match(dashboardsLayout(dashboardsView({ tree, labelSet })), dot);
  assert.match(labelsDashboardLayout(labelsView({ tree, labelSet })), dot);
});

test("label dialog: a page's ⋯ menu opens it with the page and its labels", () => {
  const html = layout(
    pageView({ tree: [node({ slug: "kb25/deploy", title: "Deploy", labels: ["Draft"] })] })
  );
  assert.match(
    html,
    /<button type="button" data-label-open data-label-slug="kb25\/deploy" data-label-title="Deploy" data-label-current="\[&quot;Draft&quot;\]">Labels<\/button>/
  );
});

test("label dialog: folders get no Labels item", () => {
  const html = layout(
    pageView({ tree: [node({ slug: "kb25/box", title: "Box", isFolder: true, isSection: true })] })
  );
  assert.doesNotMatch(html, /<button type="button" data-label-open/);
});

test("label dialog: one dialog per sidebar, carrying the palette plus orphans", () => {
  const html = layout(
    pageView({
      tree: [node({ slug: "kb25/a", title: "A", labels: ["Legacy"] })],
      labelSet: [{ name: "Draft", color: "yellow" }],
    })
  );
  assert.equal(html.match(/<dialog class="label-dialog"/g)?.length, 1);
  assert.match(
    html,
    /data-label-palette="\[\{&quot;name&quot;:&quot;Draft&quot;,&quot;color&quot;:&quot;yellow&quot;,&quot;defined&quot;:true\},\{&quot;name&quot;:&quot;Legacy&quot;,&quot;color&quot;:&quot;gray&quot;,&quot;defined&quot;:false\}\]"/
  );
  assert.match(html, /<form class="label-dialog-form" method="post" action="\/_labels\/page">/);
  assert.match(html, /<input type="radio" name="newColor" value="gray" checked \/>/);
  assert.equal(html.match(/name="newColor"/g)?.length, 10);
});

test("label dialog: a palette name cannot break out of its attribute", () => {
  const html = layout(pageView({ labelSet: [{ name: '"><script>x</script>', color: "red" }] }));
  assert.doesNotMatch(html, /"><script>x<\/script>/);
});

test("label dialog: absent outside a space", () => {
  const outside = layout(pageView({ spaceKey: "" }));
  assert.doesNotMatch(outside, /<dialog class="label-dialog"/);
});

test("label dialog: its script builds rows without markup strings", () => {
  const html = layout(pageView());
  const script = html.match(/var dialog = document\.querySelector\("\[data-label-dialog\]"\);[\s\S]*?\}\)\(\);/)?.[0] ?? "";
  assert.ok(script, "label dialog script is present");
  assert.match(script, /document\.createElement\("input"\)/);
  assert.match(script, /span\.textContent = entry\.name/);
  assert.match(script, /returnInput\.value = location\.pathname \+ location\.search/);
});

test("Help mentions labels and where to find them", () => {
  const html = layout(pageView());
  assert.match(html, /download, label, copy its link/);
  assert.match(html, /<strong>Dashboards<\/strong> button in the corner lists and searches pages by label/);
});

test("manage labels: a create form, then one row per label with rename, colour and delete", () => {
  const html = labelsDashboardLayout(labelsView());
  assert.match(html, /<section class="label-manage" id="manage-labels">/);
  assert.match(html, /<form class="label-manage-form label-create" method="post" action="\/_labels\/create">/);
  assert.match(html, /<input type="text" name="name" maxlength="40" required placeholder="New label"/);

  const rows = html.match(/<li class="label-manage-row">[\s\S]*?<\/li>/g) ?? [];
  assert.equal(rows.length, 3);
  const draft = rows[0];
  assert.match(draft, /action="\/_labels\/update"/);
  assert.match(draft, /<input type="hidden" name="name" value="Draft" \/>/);
  assert.match(draft, /<input type="text" name="newName" value="Draft"/);
  assert.match(draft, /name="newColor" value="yellow" checked/);
  assert.equal(draft.match(/ checked/g)?.length, 1);
  assert.match(draft, /<button type="button" class="button danger label-delete" data-label-delete data-label-name="Draft" data-label-pages="2 pages">Delete<\/button>/);
});

test("feedback #36: a label's Delete asks in a dialog, which then deletes it", () => {
  const html = labelsDashboardLayout(labelsView());
  const rows = html.match(/<li class="label-manage-row">[\s\S]*?<\/li>/g) ?? [];
  // No second Delete folded into the row any more.
  for (const row of rows) {
    assert.doesNotMatch(row, /<details class="label-delete"|\/_labels\/delete|Delete label/);
  }

  const dialogs = html.match(/<dialog class="label-dialog label-delete-dialog"[\s\S]*?<\/dialog>/g) ?? [];
  assert.equal(dialogs.length, 1, "one dialog serves every row");
  const dialog = dialogs[0];
  assert.match(dialog, /<form class="label-dialog-form" method="post" action="\/_labels\/delete">/);
  assert.match(dialog, /<input type="hidden" name="space" value="kb25" \/>/);
  assert.match(dialog, /<input type="hidden" name="name" value="" data-label-delete-name \/>/);
  assert.match(dialog, /<button type="button" class="button secondary" data-label-delete-close>Cancel<\/button>\s*<button type="submit" class="button danger">Delete<\/button>/);

  const script = html.match(/const confirmDelete = document\.querySelector\("\[data-label-delete-dialog\]"\);[\s\S]*?\}\)\(\);/)?.[0] ?? "";
  assert.ok(script, "the dialog's script ships with the view");
  assert.match(script, /field\.value = name;/);
  assert.match(script, /text\.textContent =/);
  assert.match(script, /confirmDelete\.showModal\(\);/);

  assert.doesNotMatch(labelsDashboardLayout(labelsView({ known: [] })), /<dialog class="label-dialog label-delete-dialog"/);
});

test("feedback #35: a label's row folds its palette behind one dot of its colour", () => {
  const html = labelsDashboardLayout(labelsView());
  const rows = html.match(/<li class="label-manage-row">[\s\S]*?<\/li>/g) ?? [];
  const draft = rows[0] ?? "";
  // Closed, it shows only the colour the label has.
  assert.match(draft, /<details class="label-color-pick" data-label-color-pick>\s*<summary class="label-color-current" title="Change colour"><span class="label-dot" data-label-color="yellow" data-label-color-dot><\/span><span class="sr-only">Colour: <span data-label-color-name>yellow<\/span><\/span>/);
  // The palette is inside it, still a field of the row's form.
  const form = draft.match(/<form class="label-manage-form" method="post" action="\/_labels\/update">[\s\S]*?<\/form>/)?.[0] ?? "";
  assert.match(form, /<div class="label-color-pop"><div class="label-swatches" role="radiogroup" aria-label="Colour for Draft">/);
  assert.match(form, /name="newColor" value="yellow" checked/);
  assert.doesNotMatch(draft, /<details open/);

  // The new label's palette stays out in the open.
  const create = html.match(/<form class="label-manage-form label-create"[\s\S]*?<\/form>/)?.[0] ?? "";
  assert.match(create, /<div class="label-swatches" role="radiogroup"/);
  assert.doesNotMatch(create, /label-color-pick/);

  const script = html.match(/const picks = Array\.from\(document\.querySelectorAll\("\[data-label-color-pick\]"\)\);[\s\S]*?\}\)\(\);/)?.[0] ?? "";
  assert.ok(script, "the picker script ships with the view");
  assert.match(script, /if \(dot\) dot\.setAttribute\("data-label-color", input\.value\);/);
  assert.match(script, /if \(pointer\) pick\.open = false;/, "a click folds it, the arrow keys do not");
});

test("manage labels: names are escaped in every form field", () => {
  const html = labelsDashboardLayout(
    labelsView({ known: [{ name: '"><b>x', color: "gray", defined: false, count: 1 }] })
  );
  assert.doesNotMatch(html, /"><b>x/);
  assert.match(html, /value="&quot;&gt;&lt;b&gt;x"/);
});

test("manage labels: the dialog links straight to the management section", () => {
  const html = layout(pageView());
  assert.match(
    html,
    /<a class="label-dialog-manage" href="\/_dashboard\/labels\?space=kb25#manage-labels">Manage labels<\/a>/
  );
});

test("search filter: the box carries the labels on offer, and its controls start hidden", () => {
  const html = layout(
    pageView({
      tree: [node({ slug: "kb25/a", title: "A", labels: ["Legacy"] })],
      labelSet: [{ name: "Draft", color: "yellow" }],
    })
  );
  assert.match(
    html,
    /<div class="sidebar-search" data-search data-search-space="kb25" data-search-labels="\[\{&quot;name&quot;:&quot;Draft&quot;,&quot;color&quot;:&quot;yellow&quot;,&quot;defined&quot;:true\},\{&quot;name&quot;:&quot;Legacy&quot;/
  );
  // Revealed by the script, and only when there is a label to pick.
  assert.match(html, /<button type="button" class="sidebar-search-filter" data-search-filter hidden/);
  assert.match(html, /<div id="kb-search-picker" class="sidebar-search-picker" role="group" aria-label="Filter by label" data-search-picker hidden><\/div>/);
  assert.match(html, /<a class="sidebar-search-more" data-search-more href="\/_dashboard\/labels\?space=kb25" hidden>Show all results<\/a>/);
});

test("search filter: requests carry the labels and stale answers are keyed on them too", () => {
  const html = layout(pageView());
  assert.match(html, /selected\.map\(\(name\) => "&label=" \+ encodeURIComponent\(name\)\)\.join\(""\)/);
  assert.match(html, /return JSON\.stringify\(\[query, selected\]\);/);
  assert.match(html, /if \(key !== lastKey\) return;/);
  assert.match(html, /cache\.set\(key, result\);/);
  assert.doesNotMatch(html, /lastQuery/);
});

test("search filter: the picked labels are kept per space for the tab", () => {
  const html = layout(pageView());
  assert.match(html, /const STORE_KEY = "kb:search-labels:" \+ space;/);
  assert.match(html, /sessionStorage\.setItem\(STORE_KEY, JSON\.stringify\(selected\)\)/);
});

test("search filter: a chip that removes itself on click does not count as an outside click", () => {
  const html = layout(pageView());
  assert.match(html, /if \(event\.composedPath\(\)\.includes\(root\)\) return;/);
});

// --- folder dialog ----------------------------------------------------------

test("folder dialog: no menu carries a bare name box any more", () => {
  const html = layout(
    pageView({
      tree: [
        node({ slug: "kb25/box", title: "Box", isSection: true, isFolder: true }),
        node({ slug: "kb25/guide", title: "Guide" }),
      ],
    })
  );
  assert.doesNotMatch(html, /placeholder="Folder name"/);
  // The one name field on the page is the dialog's.
  assert.equal(html.match(/<input[^>]*name="name"/g)?.length, 1);
});

test("folder dialog: one per sidebar, a labelled name field and both hidden targets", () => {
  const html = layout(pageView());
  assert.equal(html.match(/<dialog class="folder-dialog"/g)?.length, 1);
  assert.match(html, /<form class="label-dialog-form" method="post" action="\/_create-folder" data-folder-form novalidate>/);
  assert.match(html, /<label class="folder-dialog-label" for="folder-dialog-name">Name<\/label>/);
  assert.match(html, /<input id="folder-dialog-name" class="folder-dialog-input" type="text" name="name"/);
  assert.match(html, /<input type="hidden" name="parentSlug" value="" data-folder-parent-field \/>/);
  // Create is the starting mode, so the rename target is not sent.
  assert.match(html, /<input type="hidden" name="slug" value="" data-folder-slug-field disabled \/>/);
  assert.match(html, /<p id="folder-dialog-error" class="folder-dialog-error" role="alert" data-folder-error hidden><\/p>/);
  assert.match(html, /<button type="submit" class="button primary" data-folder-submit>Create folder<\/button>/);
});

test("folder dialog: absent outside a space", () => {
  assert.doesNotMatch(layout(pageView({ spaceKey: "" })), /<dialog class="folder-dialog"/);
});

test("folder dialog: its script switches modes and mirrors the server's name rule", () => {
  const html = layout(pageView());
  assert.match(html, /form\.action = "\/_create-folder";/);
  assert.match(html, /form\.action = "\/_rename-folder";/);
  assert.match(html, /parentField\.disabled = true;\s*parentField\.value = "";\s*slugField\.disabled = false;/);
  // The server builds the address from ASCII letters and digits only.
  assert.match(html, /if \(!\/\[a-z0-9\]\/i\.test\(name\)\)/);
  assert.match(html, /submit\.disabled = !name \|\| \(mode === "rename" && name === original\);/);
});

test("folder dialog: a folder title is escaped into the button that opens it", () => {
  const html = layout(
    pageView({
      tree: [node({ slug: "kb25/box", title: '"><b>x', isSection: true, isFolder: true })],
    })
  );
  assert.match(html, /data-folder-title="&quot;&gt;&lt;b&gt;x"/);
  assert.match(html, /data-folder-parent-title="&quot;&gt;&lt;b&gt;x"/);
});

test("views: every page with the corner has the chat, told which page is open", () => {
  const cases: Array<[string, string]> = [
    [layout(pageView({ activeSlug: "kb25/notes" })), "kb25/notes"],
    [folderLayout(folderView()), "kb25/box"],
    [editLayout(editView()), editView().activeSlug],
    [spacesLayout(spacesView()), ""],
  ];
  for (const [html, slug] of cases) {
    assert.match(html, /<button type="button" class="chat-button" data-chat-open aria-expanded="false" aria-label="Chat"/);
    assert.match(html, new RegExp(`<section class="chat-drawer" data-chat data-chat-slug="${slug}" aria-label="Chat" hidden>`));
    assert.match(html, /data-chat-pages \/> Write to KB/);
  }
});

test("views: images and PDFs are attached from the paperclip, which picks only those, or dropped on the drawer", () => {
  const html = layout(pageView());
  assert.match(html, /<button type="button" class="chat-icon-button" data-chat-attach aria-label="Attach images or PDFs"/);
  assert.match(
    html,
    /<input type="file" data-chat-file accept="\.png,\.jpg,\.jpeg,\.gif,\.webp,\.avif,\.svg,\.pdf,application\/pdf" multiple hidden \/>/
  );
  assert.match(html, /<div class="chat-drop" data-chat-drop hidden>Drop images or PDFs to attach them<\/div>/);
  assert.match(html, /<form class="chat-form" data-chat-form>\s*<div class="chat-composer">\s*<div class="chat-attachments" data-chat-attachments hidden><\/div>/);
  const script = html.slice(html.indexOf('const drawer = document.querySelector("[data-chat]")'));
  assert.match(script, /drawer\.addEventListener\("drop", \(event\) => \{\s*if \(!carriesFiles\(event\)\) return;\s*event\.preventDefault\(\);/);
  assert.match(script, /canvas\.toBlob\(resolve, "image\/jpeg", 0\.85\)/);
});

test("feedback #124: the drawer is told the server's limits, and leaves out a file over one when it is attached", () => {
  const html = layout(pageView());
  const script = html.slice(html.indexOf('const drawer = document.querySelector("[data-chat]")'));
  assert.match(script, new RegExp(`const MAX_IMAGES = ${MAX_IMAGES};\\s*const MAX_DOCUMENTS = ${MAX_DOCUMENTS};`));
  assert.match(script, new RegExp(`const MAX_DOCUMENT_BYTES = ${MAX_DOCUMENT_BYTES};\\s*const MAX_ATTACHMENT_BYTES = ${MAX_ATTACHMENT_BYTES};`));
  assert.match(script, new RegExp(`const MAX_VIEW_BYTES = ${MAX_VIEW_BYTES};`));
  // Each file in turn, against what is attached already and what it took before it.
  assert.match(
    script,
    /else if \(pdf && pdfBytes \+ file\.size > MAX_DOCUMENT_BYTES\) overPdfBytes\.push\(file\.name\);\s*else if \(bytes \+ file\.size > MAX_ATTACHMENT_BYTES\) overBytes\.push\(file\.name\);\s*else \{\s*attachments\.push\(attachment\(file\)\);/
  );
  assert.match(script, /"A message can take " \+ megabytes\(MAX_ATTACHMENT_BYTES\) \+ " of attachments at most, so " \+ leftOut\(overBytes\)/);
});

test("feedback #116: a passage added from the page goes with the next message, and is kept with the draft", () => {
  const html = layout(pageView());
  // Its chips sit over the box, beside what is attached.
  assert.match(html, /<div class="chat-attachments" data-chat-attachments hidden><\/div>\s*<div class="chat-quotes" data-chat-quotes hidden><\/div>\s*<textarea/);
  const script = html.slice(html.indexOf('const drawer = document.querySelector("[data-chat]")'));
  // Only a selection in the page's own text, taken whole, with what is either side of it.
  assert.match(script, /document\.addEventListener\("kb25:add-to-chat", async \(\) => \{\s*const passage = selectedPassage\(\);\s*if \(!passage\) return;/);
  assert.match(script, /const article = document\.querySelector\("article\.prose"\);/);
  assert.match(script, /if \(!article\.contains\(range\.commonAncestorContainer\)\) return null;/);
  assert.match(script, /return \{ slug, title: title \? squash\(title\.textContent \|\| ""\) : "", text, section, before, after \};/);
  // The doubled backslashes survive the template literal: a lone one would
  // make this /s+/ and break every passage with an s in it.
  assert.match(script, /const squash = \(text\) => text\.replace\(\/\\s\+\/g, " "\)\.trim\(\);/);
  assert.match(script, /\.filter\(\(text\) => text\.trim\(\)\)\.join\("\\n"\);/);
  // It opens the drawer, and is kept from page to page until a send the server took.
  assert.match(script, /const opening = drawer\.hidden \? openDrawer\(\) : null;/);
  assert.match(script, /session\.set\("quotes", quotes\.length \? JSON\.stringify\(quotes\) : null\);/);
  assert.match(script, /restoreImages\(\);\s*restoreQuotes\(\);/);
  assert.match(script, /dropAttachments\(sending\);\s*dropQuotes\(quoting\);/);
  // A sent one links back to its page; Send stays faded only with nothing to send.
  assert.match(script, /const link = el\("a", "chat-quote"\);\s*link\.href = part\.quote\.href;/);
  assert.match(html, /:has\(\.chat-attachments\[hidden\]\):has\(\.chat-quotes\[hidden\]\) \.chat-send:not\(\.chat-stop\)\{opacity:\.35/);
});

test("feedback #116: passages and words keep the order they were written in, and the model is sent that order", () => {
  const html = layout(pageView());
  const script = html.slice(html.indexOf('const drawer = document.querySelector("[data-chat]")'));
  // Adding a passage moves what is in the box to before it, and leaves the
  // box for what is to be said about it…
  assert.match(script, /quotes\.push\(\{ \.\.\.passage, lead: input\.value \}\);\s*input\.value = "";\s*session\.set\("draft", null\);/);
  // …in a box of its own, still to be changed, which sends on Enter as the box does.
  assert.match(script, /const box = el\("textarea", "chat-input chat-lead"\);/);
  assert.match(script, /box\.addEventListener\("keydown", sendOnEnter\);\s*box\.addEventListener\("input", \(\) => \{\s*quote\.lead = box\.value;/);
  assert.match(script, /input\.addEventListener\("keydown", sendOnEnter\);/);
  // Each passage is numbered as the model is told of it, the box asks about the last…
  assert.match(script, /quoteSource\(at \+ 1, quote\)/);
  assert.match(script, /\? "Ask about passage " \+ quotes\.length \+ "…"/);
  // …and the message goes as written: the words before each passage, the
  // passage, and the words after the last.
  assert.match(
    script,
    /for \(const quote of quoting\) \{\s*if \(quote\.lead\.trim\(\)\) parts\.push\(\{ text: quote\.lead\.trim\(\) \}\);\s*const \{ slug, section, before, after \} = quote;\s*parts\.push\(\{ quote: \{ slug, text: quote\.text, section, before, after \} \}\);\s*\}\s*if \(text\) parts\.push\(\{ text \}\);/
  );
  assert.match(script, /if \(quoting\.length\) data\.append\("parts", JSON\.stringify\(parts\)\);/);
  // A sent message shows them in that order too, numbered the same.
  assert.match(script, /for \(const part of message\.parts\) \{\s*if \(!part\.quote\) \{\s*bubble\.append\(el\("div", "chat-user-text", part\.text\)\);/);
  assert.match(script, /quoteSource\(\+\+n, part\.quote\)/);
});

test("views: the chat drawer is dark whichever theme the page is in", () => {
  const html = layout(pageView());
  // It wears the dark theme's own colours, the native pickers' scheme with them.
  assert.match(html, /\.chat-drawer\{\s*color-scheme:dark;\s*--bg:#0d1117;[^}]*--surface:#161b22;/);
  // On the dark theme's own panel grey, with no darker shade of its own.
  assert.doesNotMatch(html, /\.chat-drawer\{[^}]*--surface:#161b22;[^}]*--surface:/);
  assert.match(html, /\.chat-drawer \.prose img\{background:#f0f3f6/);
});

test("views: an unsent message, its images included, outlasts going to another page", () => {
  const html = layout(pageView());
  const script = html.slice(html.indexOf('const drawer = document.querySelector("[data-chat]")'));
  // The text is kept as it is typed and put back when the next page loads…
  assert.match(script, /session\.set\("draft", input\.value \|\| null\)/);
  assert.match(script, /input\.value = session\.get\("draft"\) \|\| "";\s*restoreImages\(\);/);
  // …and the images, which sessionStorage cannot hold, as files in IndexedDB,
  // saved whenever one is attached or removed.
  assert.match(script, /indexedDB\.open\("kb25\.chat", 1\)/);
  assert.equal(script.match(/draftImages\.set\(attachments\.map\(\(item\) => item\.file\)\)/g)?.length, 3);
  // Only a send the server took clears it; a failed one leaves the draft.
  // (Adding a passage empties the box too, into the words before the passage.)
  const failed = script.indexOf("if (!res || !res.ok)");
  const cleared = script.indexOf('session.set("draft", null);\n    autosize();\n    dropAttachments(sending);');
  assert.ok(failed > 0 && cleared > failed);
  assert.match(script, /input\.value = "";\s*session\.set\("draft", null\);\s*autosize\(\);\s*dropAttachments\(sending\);/);
});

test("feedback #120: a new launch starts with the chat closed, on a new chat, with nothing attached", () => {
  const html = layout(pageView());
  const script = html.slice(html.indexOf('const drawer = document.querySelector("[data-chat]")'));
  // The drawer open or closed, the open thread, the draft and its passages
  // last as long as the window…
  assert.match(script, /const session = keep\(\(\) => sessionStorage\);/);
  assert.match(script, /session\.set\("open", open \? "1" : null\);/);
  assert.match(script, /let threadId = session\.get\("thread"\);/);
  assert.doesNotMatch(script, /saved\.(get|set)\("(open|thread|draft|quotes)"/);
  // …and what 0.24.0 and earlier kept for good goes.
  assert.match(script, /for \(const key of \["open", "thread", "draft", "quotes"\]\) saved\.set\(key, null\);/);
  // The draft's files are kept under this window's own name, and the first
  // page of a launch, which finds none, clears what earlier windows left
  // before it saves or reads its own.
  assert.match(script, /let name = session\.get\("files"\);\s*const fresh = !name;\s*if \(fresh\) \{\s*name = newId\(\);\s*session\.set\("files", name\);/);
  assert.match(script, /if \(fresh\) run\("readwrite", \(store\) => store\.clear\(\)\);\s*return \{\s*get: \(\) => run\("readonly", \(store\) => store\.get\(name\)\),/);
  assert.doesNotMatch(script, /"images"\)/);
});

test("views: the open chat comes back as the last page left it, and the server's thread replaces it in one step", () => {
  const html = layout(pageView());
  const script = html.slice(html.indexOf('const drawer = document.querySelector("[data-chat]")'));
  // Each page keeps what its drawer shows as it goes, up to a size that
  // leaves the tabs' share of sessionStorage alone…
  assert.match(script, /window\.addEventListener\("pagehide", keepView\)/);
  assert.match(script, /const VIEW_KEY = "kb25\.chat\.view";/);
  assert.match(script, /if \(text\.length > VIEW_LIMIT\) sessionStorage\.removeItem\(VIEW_KEY\);\s*else sessionStorage\.setItem\(VIEW_KEY, text\);/);
  // …and the next draws it before its first paint, only for the chat it opens.
  assert.match(script, /if \(session\.get\("open"\) === "1"\) \{\s*setOpen\(true\);\s*restoreView\(\);\s*start\(false\);/);
  assert.match(script, /if \(!view \|\| \(thread \? thread\.id : null\) !== threadId\) return;/);
  // A loaded thread is drawn out of sight and put in the log at once, never
  // by emptying the log first. Only a page put back from the cache empties
  // it, forgetting what it drew, and draws it again before it paints.
  assert.match(script, /log\.replaceChildren\(next\.node\);/);
  assert.equal(script.match(/log\.replaceChildren\(\);/g)?.length, 1);
  assert.match(script.match(/function forget\(\) \{[\s\S]*?\n  \}/)?.[0] ?? "", /log\.replaceChildren\(\);/);
  // A running turn's replay goes with it, until the stream says it is live.
  assert.match(script, /if \(thread\.running\) return attach\(next\);/);
  assert.match(script, /if \(event\.type === "live"\) \{\s*if \(!pending\) return;\s*pending = false;[^}]*?setActivity\(next\.activity\);\s*if \(question && stepBlock\) question\.after\(stepBlock\);\s*setSteps\(next\.steps\);\s*settle\(next\);/);
  // The activity line, and the turn's steps over it, are up before the log
  // is scrolled to its end, which they would otherwise cover by their own
  // height until the server's thread came (feedback #102).
  assert.match(script, /if \(thread && thread\.running\) \{\s*setBusy\(true\);\s*setActivity\(thread\.activity\);\s*setSteps\([^;]*\);\s*\}\s*settle\(next\);/);
  // A thread asked for after another is not drawn over by the first.
  assert.match(script, /if \(ticket !== loads\) return;/);
});

test("feedback #129: a page Back puts back draws the chat as the window has it, not as it was left", () => {
  const html = layout(pageView());
  const script = html.slice(html.indexOf('const drawer = document.querySelector("[data-chat]")'));
  // forget, show, the pageshow listener and the first show, run against the
  // window's storage and stand-ins for the rest of the script.
  const tail = script.match(/\n  function forget\(\) \{[\s\S]*?\n  show\(\);\n/)?.[0] ?? "";
  assert.ok(tail, "the script ends with forget, show and its listener");
  const calls: string[] = [];
  const stored = new Map<string, string>([["open", "1"], ["thread", "earlier"]]);
  const session = {
    get: (key: string) => stored.get(key) ?? null,
    set: (key: string, value: string | null) => (value === null ? stored.delete(key) : stored.set(key, value)),
  };
  const listeners = new Map<string, (event: { persisted: boolean }) => void>();
  const node = () => ({ hidden: false, textContent: "" });
  const env = {
    calls,
    session,
    saved: { get: () => null },
    window: { addEventListener: (type: string, fn: (event: { persisted: boolean }) => void) => listeners.set(type, fn) },
    log: { ...node(), replaceChildren: () => calls.push("log emptied") },
    titleEl: { ...node(), textContent: "An earlier chat" },
    engineLabel: node(),
    enginePicker: node(),
    runRow: node(),
    history: { ...node(), hidden: false },
    setup: node(),
    form: node(),
    input: { value: "" },
    URL: { revokeObjectURL: (url: string) => calls.push("revoke " + url) },
  };
  const page = new Function(
    "env",
    `const { calls, session, saved, window, log, titleEl, engineLabel, enginePicker, runRow, history, setup, form, input, URL } = env;
    let loads = 0;
    let loaded = true;
    let engines = [{ id: "claude" }];
    let threadId = session.get("thread");
    let threadEngine = "claude";
    let shownThread = "earlier";
    let pane = { node: log, messages: [{ role: "user" }] };
    let attachments = [{ url: "blob:image" }];
    const closeSource = () => calls.push("closeSource");
    const setBusy = (on) => calls.push("setBusy " + on);
    const renderAttachments = () => calls.push("renderAttachments " + attachments.length);
    const setPages = (on) => calls.push("setPages " + on);
    const restoreImages = () => calls.push("restoreImages");
    const restoreQuotes = () => calls.push("restoreQuotes");
    const setOpen = (open) => calls.push("setOpen " + open);
    const restoreView = () => calls.push("restoreView " + threadId);
    const start = (fresh) => calls.push("start " + fresh);
    ${tail}
    return () => ({ loads, loaded, engines, threadId, threadEngine, shownThread, pane, attachments });`
  )(env) as () => Record<string, unknown>;
  // The page loads with the drawer open on a chat, drawn before it paints.
  assert.deepEqual(calls, ["setPages false", "restoreImages", "restoreQuotes", "setOpen true", "restoreView earlier", "start false"]);
  // On the next page the drawer is closed, a new chat started and a message
  // begun; then Back puts the first page back as it was left.
  stored.delete("open");
  stored.set("thread", "later");
  stored.set("draft", "Half a question");
  calls.length = 0;
  listeners.get("pageshow")?.({ persisted: false });
  assert.deepEqual(calls, [], "a page that loads has drawn the drawer already");
  listeners.get("pageshow")?.({ persisted: true });
  // It stops following the turn it followed, lets go of the files it drew
  // (the window keeps them), and draws the drawer closed, as the window has it.
  assert.deepEqual(calls, [
    "closeSource",
    "setBusy false",
    "log emptied",
    "revoke blob:image",
    "renderAttachments 0",
    "setPages false",
    "restoreImages",
    "restoreQuotes",
    "setOpen false",
  ]);
  const state = page();
  assert.equal(state.threadId, "later");
  assert.equal(state.loaded, false);
  assert.deepEqual(state.engines, []);
  assert.equal(state.threadEngine, null);
  assert.equal(state.shownThread, null);
  assert.deepEqual(state.pane, { node: env.log, messages: [] });
  assert.deepEqual(state.attachments, []);
  assert.equal(state.loads, 1, "a thread still loading is not drawn");
  assert.equal(env.input.value, "Half a question");
  assert.equal(env.titleEl.textContent, "New chat");
  assert.equal(env.history.hidden, true);
  assert.equal(stored.get("thread"), "later");
  // Left open elsewhere, the drawer comes back open, on the window's chat.
  stored.set("open", "1");
  calls.length = 0;
  listeners.get("pageshow")?.({ persisted: true });
  assert.deepEqual(calls.slice(-3), ["setOpen true", "restoreView later", "start false"]);
});

test("views: a turn's steps open in the log, under its question, and stay with the thread", () => {
  const html = layout(pageView());
  // The activity line is a button, idle until the turn has a step (feedback #130).
  assert.match(
    html,
    /<button type="button" class="chat-activity-line" data-chat-steps-toggle aria-expanded="false" disabled>\s*<span class="chat-activity-text" data-chat-activity-text role="status"><\/span>\s*<\/button>/
  );
  const script = html.slice(html.indexOf('const drawer = document.querySelector("[data-chat]")'));
  // A block in the log: a row saying how long the turn worked, counting up
  // from its question while it runs, and the list, with no count of them.
  assert.match(script, /const head = el\("button", "chat-steps-head", label\);/);
  assert.match(script, /const workedFor = \(took\) => \(typeof took === "number" \? "Worked for " \+ duration\(took\) : "Steps"\);/);
  assert.match(script, /stepBlock\.firstChild\.textContent = "Working for " \+ duration\(Date\.now\(\) - turnStart\);/);
  assert.match(script, /turnStart = Date\.parse\(event\.message\.at\) \|\| Date\.now\(\);/);
  assert.match(script, /ticker = on \? setInterval\(tick, 1000\) : null;/);
  const durationSource = script.match(/function duration\(ms\) \{[\s\S]*?\n  \}/)?.[0] ?? "";
  const duration = new Function(`${durationSource}\nreturn duration;`)() as (ms: number) => string;
  assert.deepEqual(
    [0, 999, 42_400, 60_000, 65_000, 3_600_000, 3_720_000].map(duration),
    ["0s", "0s", "42s", "1m", "1m 5s", "1h", "1h 2m"]
  );
  assert.doesNotMatch(script, /" steps"/);
  // The running turn's goes under its question and over its reply; out of
  // sight while a loaded thread catches up, it stays where it was.
  assert.match(script, /question = into\.node\.lastChild;\s*turnStart = [^\n]*\n\s*\/\/[^\n]*\n\s*if \(!stepBlock\) stepBlock = stepsBlock\(false, ""\);\s*if \(!pending\) question\.after\(stepBlock\);/);
  assert.match(script, /setActivity\(next\.activity\);\s*if \(question && stepBlock\) question\.after\(stepBlock\);\s*setSteps\(next\.steps\);/);
  assert.match(script, /next\.node\.append\(\(stepBlock = stepsBlock\(false, ""\)\)\);\s*\}\s*if \(thread\.streaming\)/);
  // Each step event replaces the step at its place in the turn.
  assert.match(script, /\} else if \(event\.type === "step"\) \{\s*step\(event\);/);
  assert.match(script, /if \(pending\) next\.steps\[event\.n\] = \{ state: event\.state, text: event\.text \};\s*else setStep\(event\);/);
  // When the turn ends, its block stays where it is, as the thread's steps
  // message, which a thread drawn later draws in its place.
  assert.match(script, /event\.message\.role === "steps" && stepBlock && question\) \{[^}]*into\.messages\.push\(event\.message\);\s*fillBlock\(stepBlock, event\.message\.steps \|\| \[\]\);\s*stepBlock\.firstChild\.textContent = workedFor\(event\.message\.took\);/);
  assert.match(script, /\} else if \(message\.role === "steps"\) \{\s*const block = stepsBlock\(stepsOpen\(\), workedFor\(message\.took\)\);\s*fillBlock\(block, message\.steps \|\| \[\]\);\s*node\.append\(block\);/);
  // Steps are open while the window says so, from page to page and turn to
  // turn; a past turn's row opens or closes that turn's alone.
  assert.match(script, /const stepsOpen = \(\) => session\.get\("steps"\) === "1";/);
  assert.match(script, /session\.set\("steps", open \? "1" : null\);/);
  assert.match(script, /if \(block === stepBlock\) return toggleSteps\(\);\s*openBlock\(block, list\.hidden\);/);
  assert.match(script, /activity: activityLine\.textContent,\s*steps,/);
  // A turn that left no steps message takes its steps with its line.
  assert.match(script, /setActivity\(""\);\s*setSteps\(\[\]\);[^}]*if \(stepBlock\) stepBlock\.remove\(\);\s*stepBlock = null;/);
});

test("views: the page the chat is told about is escaped into its attribute", () => {
  const html = layout(pageView({ activeSlug: 'kb25/"><b>x' }));
  assert.match(html, /data-chat-slug="kb25\/&quot;&gt;&lt;b&gt;x"/);
});

test("views: the chat posts to its thread and follows the turn's event stream", () => {
  const html = layout(pageView());
  const script = html.slice(html.indexOf('const drawer = document.querySelector("[data-chat]")'));
  assert.match(script, /fetch\("\/_chat\/threads\/" \+ threadId \+ "\/messages", \{ method: "POST", body: data \}\)/);
  assert.match(script, /data\.append\("text", text\);\s*if \(pages\.checked\) data\.append\("forcePages", "true"\);\s*data\.append\("slug", slug\);\s*if \(!threadEngine && engine\) data\.append\("engine", engine\);/);
  // Each image goes as it is, with the copy made for the model beside it,
  // numbered among the images; a PDF goes as it is.
  assert.match(script, /if \(item\.pdf\) return data\.append\("document", item\.file, item\.file\.name\);/);
  // A Codex chat leaves PDFs out, and says why (feedback #57).
  assert.match(script, /for \(const file of codex \? images : images\.concat\(pdfs\)\) \{/);
  assert.match(script, /PDFs work only with Claude Code for now, so they were left out\./);
  // A copy too big for the server to keep stays behind (feedback #124).
  assert.match(
    script,
    /data\.append\("image", item\.file, item\.file\.name\);\s*if \(copies\[at\] && copies\[at\]\.size <= MAX_VIEW_BYTES\) data\.append\("view-" \+ n, copies\[at\], "view\.jpg"\);\s*n \+= 1;/
  );
  assert.match(script, /new EventSource\("\/_chat\/threads\/" \+ threadId \+ "\/events"\)/);
  assert.match(script, /"\/_chat\/status" \+ \(fresh \? "\?fresh=1" : ""\)/);
  // The report links every page the turn wrote, and server text stays text.
  assert.match(script, /link\.href = change\.href/);
  assert.match(script, /new DOMParser\(\)\.parseFromString\(message\.html, "text\/html"\)/);
  // The Write to KB toggle survives the page loads between them, and later
  // launches too.
  assert.match(script, /storage\(\)\.setItem\("kb25\.chat\." \+ key, value\)/);
  assert.match(script, /const saved = keep\(\(\) => localStorage\);/);
  assert.match(script, /saved\.set\("pages", on \? "1" : null\);/);
});

test("views: the chat offers Claude or Codex for a new chat and names a thread's engine", () => {
  const html = layout(pageView());
  assert.match(html, /<div class="chat-engines" data-chat-engines role="radiogroup" aria-label="Run this chat on" hidden><\/div>/);
  assert.match(html, /<span class="chat-engine" data-chat-engine hidden><\/span>/);
  const script = html.slice(html.indexOf('const drawer = document.querySelector("[data-chat]")'));
  // The switch only when two engines are ready and the chat has not begun.
  assert.match(script, /enginePicker\.hidden = !\(both && !threadEngine\)/);
  assert.match(script, /saved\.set\("engine", engine\.id\)/);
  // Setup help covers both programs.
  assert.match(script, /codex: \{ url: "https:\/\/github\.com\/openai\/codex", login: "codex login", update: "codex update" \}/);
});

test("views: the chat picks a model and effort from what the engine listed, per engine", () => {
  const html = layout(pageView());
  // A row under the box, beside the engine switch, hidden until there is something to show.
  assert.match(
    html,
    /<div class="chat-meta chat-run" data-chat-run hidden>\s*<div class="chat-engines" data-chat-engines[^>]*><\/div>\s*<select class="chat-select" data-chat-model aria-label="Model"[^>]*><\/select>\s*<select class="chat-select" data-chat-effort aria-label="Effort"[^>]*><\/select>\s*<\/div>/
  );
  const script = html.slice(html.indexOf('const drawer = document.querySelector("[data-chat]")'));
  assert.match(script, /runRow\.hidden = !models && enginePicker\.hidden/);
  // Only the engine's own models, no Default: the last pick, else what it starts on.
  assert.match(script, /modelPicker\.replaceChildren\(\.\.\.models\.map\(\(m\) => option\(m\.id, m\.name\)\)\)/);
  assert.match(script, /models\.find\(\(m\) => m\.id === saved\.get\("model\." \+ engine\.id\)\) \|\|\s*models\.find\(\(m\) => m\.id === engine\.start\.model\)/);
  assert.match(script, /saved\.set\("model\." \+ \(threadEngine \|\| chosenEngine\(\)\), modelPicker\.value \|\| null\)/);
  assert.match(script, /saved\.set\("effort\." \+ \(threadEngine \|\| chosenEngine\(\)\), effortPicker\.value \|\| null\)/);
  // Only efforts the model takes, the last pick first; none shown for a model that takes none.
  assert.match(script, /const wanted = \[saved\.get\("effort\." \+ engine\.id\), engine\.start\.effort, "high"\]/);
  assert.match(script, /effortPicker\.hidden = !efforts\.length/);
  assert.doesNotMatch(script, /Default (model|effort)/);
  assert.match(script, /if \(modelPicker\.value\) data\.append\("model", modelPicker\.value\);\s*if \(effortPicker\.value\) data\.append\("effort", effortPicker\.value\);/);
});

// --- tabs (feedback #18) -------------------------------------------------------

interface Tab {
  id: string;
  url: string;
  title: string;
}
interface Tabs {
  tabs: Tab[];
  active: string;
}
interface ScrollMemory {
  at: Record<string, number>;
  recent: string[];
}
interface TabModel {
  tabsValid(saved: unknown): Tabs | null;
  tabsArrive(state: Tabs, here: string, title: string, navType: string, newId: () => string): Tabs;
  tabsOpen(state: Tabs, url: string, title: string, newId: () => string): Tab;
  tabsClose(state: Tabs, id: string): Tabs;
  tabsCloseOthers(state: Tabs): Tabs;
  tabsMoved(state: Tabs, moves: unknown[]): Tabs;
  scrollFor(memory: unknown, here: string): number;
  scrollRemember(memory: unknown, here: string, y: number, keep: string[]): ScrollMemory;
}

/** TAB_MODEL's functions, run the way the page runs them. */
function tabModel(): TabModel {
  return new Function(
    `${TAB_MODEL}\nreturn { tabsValid, tabsArrive, tabsOpen, tabsClose, tabsCloseOthers, tabsMoved, scrollFor, scrollRemember };`
  )() as TabModel;
}

/** Ids t1, t2, … in the order they are asked for. */
function ids(): () => string {
  let n = 0;
  return () => `t${++n}`;
}

function urls(state: Tabs): string[] {
  return state.tabs.map((t) => t.url);
}

function openUrl(state: Tabs): string | undefined {
  return state.tabs.find((t) => t.id === state.active)?.url;
}

test("tabs: the first page loaded is the one tab, and a page loading takes over the open tab", () => {
  const m = tabModel();
  const id = ids();
  const state = m.tabsArrive({ tabs: [], active: "" }, "/kb25/a", "A", "navigate", id);
  assert.deepEqual(state, { tabs: [{ id: "t1", url: "/kb25/a", title: "A" }], active: "t1" });

  m.tabsOpen(state, "/kb25/b", "B", id);
  // Following a link in the open tab changes that tab, not the other one.
  m.tabsArrive(state, "/kb25/c", "C", "navigate", id);
  assert.deepEqual(urls(state), ["/kb25/a", "/kb25/c"]);
  assert.equal(openUrl(state), "/kb25/c");
  assert.equal(state.tabs[1].title, "C");
});

test("tabs: Back to a page another tab holds goes back to that tab", () => {
  const m = tabModel();
  const id = ids();
  const state = m.tabsArrive({ tabs: [], active: "" }, "/kb25/a", "A", "navigate", id);
  m.tabsOpen(state, "/kb25/b", "B", id);
  m.tabsArrive(state, "/kb25/b", "B", "navigate", id);

  m.tabsArrive(state, "/kb25/a", "A", "back_forward", id);
  assert.deepEqual(urls(state), ["/kb25/a", "/kb25/b"], "nothing is copied into the open tab");
  assert.equal(openUrl(state), "/kb25/a");

  // A page no tab holds still lands in the open one.
  m.tabsArrive(state, "/kb25/z", "Z", "back_forward", id);
  assert.deepEqual(urls(state), ["/kb25/z", "/kb25/b"]);
});

test("tabs: a new tab opens beside the open one, and a page already in a tab is switched to", () => {
  const m = tabModel();
  const id = ids();
  const state = m.tabsArrive({ tabs: [], active: "" }, "/kb25/a", "A", "navigate", id);
  m.tabsOpen(state, "/kb25/c", "C", id);
  state.active = state.tabs[0].id;
  m.tabsOpen(state, "/kb25/b", "B", id);
  assert.deepEqual(urls(state), ["/kb25/a", "/kb25/b", "/kb25/c"]);
  assert.equal(openUrl(state), "/kb25/b");

  const again = m.tabsOpen(state, "/kb25/c", "C", id);
  assert.equal(state.tabs.length, 3, "no second tab of the same page");
  assert.equal(state.active, again.id);
  assert.equal(openUrl(state), "/kb25/c");
});

test("tabs: closing the open tab opens the one after it, or else the one before", () => {
  const m = tabModel();
  const state: Tabs = {
    tabs: [
      { id: "a", url: "/kb25/a", title: "A" },
      { id: "b", url: "/kb25/b", title: "B" },
      { id: "c", url: "/kb25/c", title: "C" },
    ],
    active: "b",
  };
  m.tabsClose(state, "b");
  assert.equal(state.active, "c");
  m.tabsClose(state, "c");
  assert.equal(state.active, "a");
  // Closing one that is not open leaves the open one be.
  state.tabs.push({ id: "d", url: "/kb25/d", title: "D" });
  m.tabsClose(state, "d");
  assert.equal(state.active, "a");
  assert.deepEqual(urls(state), ["/kb25/a"]);
});

test("tabs: closing the others keeps only the open tab, and the strip slides off", () => {
  const m = tabModel();
  const state: Tabs = {
    tabs: [
      { id: "a", url: "/kb25/a", title: "A" },
      { id: "b", url: "/kb25/b", title: "B" },
      { id: "c", url: "/kb25/c", title: "C" },
    ],
    active: "b",
  };
  m.tabsCloseOthers(state);
  assert.deepEqual(state, { tabs: [{ id: "b", url: "/kb25/b", title: "B" }], active: "b" });
  // With no open tab to keep, nothing is closed rather than everything.
  const stray: Tabs = { tabs: [{ id: "a", url: "/kb25/a", title: "A" }], active: "gone" };
  assert.equal(m.tabsCloseOthers(stray).tabs.length, 1);

  const html = layout(pageView());
  assert.match(html, /tabsCloseOthers\(state\);\s*save\(\);\s*for \(const item of list\.querySelectorAll\("\.tab:not\(\.is-open\)"\)\) item\.classList\.add\("is-closing"\);\s*showStrip\(false, true\);/);
  assert.match(html, /the button at its left end closes all but the one you are on/);
});

test("feedback #29: Cmd/Ctrl+W closes the open tab, but never the last one", () => {
  for (const html of [layout(pageView()), editLayout(editView())]) {
    const tabs = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
      .map((m) => m[1])
      .find((s) => s.includes('const TABS_KEY = "kb25.tabs"'));
    assert.ok(tabs);
    assert.match(tabs, /if \(event\.key\.toLowerCase\(\) !== "w"\) return;\s*event\.preventDefault\(\);\s*if \(state\.tabs\.length > 1\) closeTab\(state\.active\);/);
    // Before the editor's early return, so it closes the editor's tab too.
    const editorReturn = tabs.indexOf('if (strip.hasAttribute("data-no-scroll-memory")) {');
    assert.ok(editorReturn > 0);
    assert.ok(tabs.indexOf('!== "w"') < editorReturn);
  }
  assert.match(layout(pageView()), /<dt><kbd>&#8984;<\/kbd> \/ <kbd>Ctrl<\/kbd> \+ <kbd>W<\/kbd><\/dt>\s*<dd>Close the tab you are on, when more than one is open<\/dd>/);
});

test("tabs: only paths on this site come back from storage", () => {
  const m = tabModel();
  assert.equal(m.tabsValid(null), null);
  assert.equal(m.tabsValid({ tabs: "nope" }), null);
  const state = m.tabsValid({
    tabs: [
      { id: "a", url: "/kb25/a", title: "A" },
      { id: "b", url: "//evil.example/x", title: "B" },
      { id: "c", url: "/\\evil.example/x", title: "C" },
      { id: "d", url: "javascript:alert(1)", title: "D" },
      { id: "a", url: "/kb25/again", title: "dup" },
      { id: "e", url: "/kb25/e" },
    ],
    active: "a",
  });
  assert.deepEqual(state, {
    tabs: [
      { id: "a", url: "/kb25/a", title: "A" },
      { id: "e", url: "/kb25/e", title: "" },
    ],
    active: "a",
  });
});

test("tabs: a page moved in the sidebar takes its tab and its subpages' tabs along", () => {
  const m = tabModel();
  const state: Tabs = {
    tabs: [
      { id: "a", url: "/kb25/notes", title: "Notes" },
      { id: "b", url: "/kb25/notes/today", title: "Today" },
      { id: "c", url: "/kb25/notes-old", title: "Old notes" },
    ],
    active: "c",
  };
  m.tabsMoved(state, [{ oldSlug: "kb25/notes", newSlug: "kb25/archive/notes" }, null]);
  assert.deepEqual(urls(state), ["/kb25/archive/notes", "/kb25/archive/notes/today", "/kb25/notes-old"]);
});

test("scroll memory: the page being read and the three before it, plus every page in a tab", () => {
  const m = tabModel();
  let memory: unknown = null;
  for (const [i, url] of ["/kb25/a", "/kb25/b", "/kb25/c", "/kb25/d", "/kb25/e"].entries()) {
    memory = m.scrollRemember(memory, url, (i + 1) * 100, ["/kb25/a"]);
  }
  const kept = memory as ScrollMemory;
  assert.deepEqual(kept.recent, ["/kb25/e", "/kb25/d", "/kb25/c", "/kb25/b"]);
  // /kb25/a fell out of the recent pages but stays, because a tab holds it.
  assert.deepEqual(kept.at, { "/kb25/a": 100, "/kb25/b": 200, "/kb25/c": 300, "/kb25/d": 400, "/kb25/e": 500 });

  // Closing its tab lets it go at the next save.
  memory = m.scrollRemember(memory, "/kb25/e", 0, []);
  assert.equal(m.scrollFor(memory, "/kb25/a"), 0);
  assert.equal(m.scrollFor(memory, "/kb25/b"), 200);
  // Back at the top is kept too, so an old place cannot come back.
  assert.equal((memory as ScrollMemory).at["/kb25/e"], 0);
  assert.equal(m.scrollFor(memory, "/kb25/e"), 0);
  // Revisiting a page moves it to the front without a second entry.
  memory = m.scrollRemember(memory, "/kb25/c", 350, []);
  assert.deepEqual((memory as ScrollMemory).recent, ["/kb25/c", "/kb25/e", "/kb25/d", "/kb25/b"]);
  assert.equal(m.scrollFor(memory, "/kb25/c"), 350);
  assert.equal(m.scrollFor({ at: "junk" }, "/kb25/c"), 0);
});

test("feedback #38: Back and Forward lead the tab strip, and the sidebar without one", () => {
  const views: Array<[string, string]> = [
    ["page", layout(pageView())],
    ["folder", folderLayout(folderView())],
    ["edit", editLayout(editView())],
    ["dashboard", dashboardLayout(dashboardView())],
    ["spaces", spacesLayout(spacesView())],
  ];
  for (const [name, html] of views) {
    // In the strip, before Close other tabs.
    const strip = html.match(/<nav class="tab-strip"[\s\S]*?<\/nav>/)?.[0] ?? "";
    assert.match(strip, /hidden><div class="page-nav" role="group" aria-label="History"><button type="button" class="page-nav-button" data-page-back aria-label="Back" title="Back"><svg [^>]*><path [^>]*\/><\/svg><\/button><button type="button" class="page-nav-button" data-page-forward aria-label="Forward" title="Forward"><svg [^>]*><path [^>]*\/><\/svg><\/button><\/div><button type="button" class="tabs-close-others"/, name);
    // And beside the site's name, wherever there is a sidebar.
    if (html.includes('<aside class="sidebar">')) {
      assert.match(html, /<aside class="sidebar">\s*<div class="sidebar-top"><div class="page-nav" role="group" aria-label="History">[\s\S]*?<\/div><a class="brand" href="\/">KB<\/a><button type="button" class="page-nav-button sidebar-toggle" data-sidebar-toggle aria-label="Hide sidebar"[\s\S]*?<\/button><\/div>/, name);
    }
    assert.match(html, /<script>\s*\(\(\) => \{\s*const nav = window\.navigation;/, name);
  }
  const html = layout(pageView());
  assert.match(html, /if \(target\.closest\("\[data-page-back\]"\)\) history\.back\(\);\s*else if \(target\.closest\("\[data-page-forward\]"\)\) history\.forward\(\);/);
  assert.match(html, /button\.disabled = !nav\.canGoBack;/);
  assert.match(html, /button\.disabled = !nav\.canGoForward;/);
  // One pair at a time: the strip's takes over when it slides in.
  assert.match(html, /html\.has-tabs \.sidebar-top \.page-nav\{display:none\}/);
  assert.match(html, /The arrows at the top left go back and forward between the pages you have opened/);
});

test("feedback #48: an arrow with nowhere to go is dim from the first paint", () => {
  const views: Array<[string, string]> = [
    ["page", layout(pageView())],
    ["folder", folderLayout(folderView())],
    ["edit", editLayout(editView())],
    ["dashboard", dashboardLayout(dashboardView())],
    ["spaces", spacesLayout(spacesView())],
  ];
  for (const [name, html] of views) {
    // Decided in <head>, before either pair of buttons is parsed.
    const head = html.slice(0, html.indexOf("</head>"));
    assert.match(head, /classList\.toggle\("kb-no-back", !nav\.canGoBack\);\s*document\.documentElement\.classList\.toggle\("kb-no-forward", !nav\.canGoForward\);/, name);
    assert.match(html, /\.page-nav-button:disabled,html\.kb-no-back \[data-page-back\],html\.kb-no-forward \[data-page-forward\]\{opacity:\.35; cursor:default\}/, name);
  }
  // And kept up as the page moves through history, with the buttons' own state.
  assert.match(layout(pageView()), /root\.classList\.toggle\("kb-no-back", !nav\.canGoBack\);\s*root\.classList\.toggle\("kb-no-forward", !nav\.canGoForward\);\s*for \(const button of document\.querySelectorAll\("\[data-page-back\]"\)\)/);
});

test("tabs: every view with the corner draws the strip first, hidden until there are two", () => {
  const views: Array<[string, string]> = [
    ["page", layout(pageView())],
    ["folder", folderLayout(folderView())],
    ["edit", editLayout(editView())],
    ["dashboard", dashboardLayout(dashboardView())],
    ["spaces", spacesLayout(spacesView())],
  ];
  for (const [name, html] of views) {
    const strip = html.indexOf('<nav class="tab-strip" data-tabs');
    assert.ok(strip > 0, `${name}: has the strip`);
    assert.ok(strip > html.indexOf('<div class="session-corner">'), `${name}: after the corner it measures`);
    const aside = html.indexOf('<aside class="sidebar">');
    if (aside >= 0) assert.ok(strip < aside, `${name}: before the sidebar it makes room above`);
    assert.match(html, /<nav class="tab-strip"[^>]* aria-label="Open pages" hidden><div class="page-nav" role="group" aria-label="History">[\s\S]*?<\/div><button type="button" class="tabs-close-others" data-tabs-close-others aria-label="Close other tabs" title="Close other tabs"><svg [^>]*>[\s\S]*?<\/svg><\/button><div class="tab-list" data-tab-list><\/div><\/nav>\s*<script>/, name);
  }
  assert.match(layout(pageView({ title: 'Q & "A"' })), /data-tab-title="Q &amp; &quot;A&quot;"/);
  assert.match(spacesLayout(spacesView()), /data-tab-title="Spaces"/);
  // The editor is not read, so it keeps no place of its own.
  assert.match(editLayout(editView()), /<nav class="tab-strip"[^>]* data-no-scroll-memory /);
  assert.doesNotMatch(layout(pageView()), /data-no-scroll-memory /);
  assert.doesNotMatch(updateGateLayout(gateView()), /data-tabs/);
});

test("tabs: only crescent's own window reopens what it had open", () => {
  const strip = (html: string) => html.match(/<nav class="tab-strip"[^>]*>/)?.[0] ?? "";
  assert.doesNotMatch(strip(layout(pageView())), /data-tabs-reopen/);
  assert.match(strip(asDesktop(() => layout(pageView()))), /data-tabs-reopen/);
  const script = layout(pageView());
  // Once per window, on the home page it opens on, and only with a window's own storage.
  assert.match(script, /if \(fresh && reopen && here === "\/"\) \{/);
  assert.match(script, /const fresh = windowed && !state;/);
  // The tab put back is marked, so it isn't counted as visited (views/visits.ts).
  assert.match(script, /write\("sessionStorage", "kb25\.reopened", last\.url\);\s*location\.replace\(last\.url\);/);
});

test("tabs: Cmd/Ctrl-click on a link opens a tab, and shift-click starts a range at the page clicked", () => {
  const html = layout(pageView());
  const move = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes("function selectRange"));
  assert.ok(move);
  // Cmd/Ctrl no longer toggles a page into the selection.
  assert.match(move, /if \(event\.metaKey \|\| event\.ctrlKey\) return;\s*if \(event\.shiftKey\) \{/);
  assert.doesNotMatch(move, /selected\.delete\(slug\)/);
  // No anchor until the first shift-click, which therefore selects one page.
  assert.match(move, /let anchorIndex = -1;/);
  assert.match(move, /if \(anchorIndex < 0 \|\| selected\.size === 0\) anchorIndex = index;/);
  // A drag that moves pages tells the tabs where they went.
  assert.equal([...move.matchAll(/if \(window\.kbTabs\) window\.kbTabs\.moved\(result\.moved\);/g)].length, 2);

  const tabs = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes('const TABS_KEY = "kb25.tabs"'));
  assert.ok(tabs);
  assert.match(tabs, /window\.addEventListener\("click", \(event\) => \{\s*if \(event\.button !== 0 \|\| !\(event\.metaKey \|\| event\.ctrlKey\) \|\| event\.altKey\) return;/);
  // Any link to a page, in the sidebar or not, once the document's own
  // listeners have had their turn; never a file.
  assert.match(tabs, /if \(event\.defaultPrevented\) return null;\s*const link = [^\n]*closest\("a\[href\]"\)/);
  assert.match(tabs, /link\.hasAttribute\("download"\)/);
  assert.match(tabs, /if \(path\.split\("\?"\)\[0\]\.split\("\/"\)\[2\] === "_assets"\) return null;/);
  // The window would hand a modified click on a tab to the browser.
  assert.match(tabs, /if \(!item\) return;\s*\/\/[^\n]*\n\s*event\.preventDefault\(\);/);

  assert.match(html, /<dt><kbd>&#8984;<\/kbd> \/ <kbd>Ctrl<\/kbd> \+ click<\/dt>\s*<dd>Open a page in a new tab, from the sidebar or any link to it<\/dd>/);
  assert.match(html, /<dt><kbd>Shift<\/kbd> \+ click<\/dt>/);
});

const pageHtml = () => layout(pageView());

test("tabs: a place comes back only for a page opened afresh, without a #section", () => {
  const tabs = [...pageHtml().matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes('const SCROLL_KEY = "kb25.scroll"'));
  assert.ok(tabs);
  assert.match(tabs, /let placing = navType\(\) === "navigate" && \(toSection \|\| \(target > 0 && !location\.hash\)\);/);
  assert.doesNotMatch(tabs, /scrollRestoration/, "Back and reload keep the browser's own restore");
  // Leaving before the page is back in place keeps the place, not the top.
  assert.match(tabs, /const y = placing \? target : Math\.round\(window\.scrollY\);/);
  assert.match(tabs, /window\.addEventListener\("pagehide", remember\);/);
  // Out of sight until it is in place, so it never slides down from the top;
  // and shown after two seconds whatever happens to the script.
  assert.match(tabs, /root\.classList\.add\("kb-placing"\);/);
  assert.match(tabs, /root\.classList\.remove\("kb-placing"\);/);
  assert.match(pageHtml(), /html\.kb-placing main,html\.kb-placing \.toc\{visibility:hidden; animation:kb-show 0s 2s forwards\}/);
  assert.match(pageHtml(), /@keyframes kb-show\{to\{visibility:visible\}\}/);
  // Then held: what is at the top of the view stays there as the page grows.
  assert.match(tabs, /const moved = anchor\.getBoundingClientRect\(\)\.top - anchorTop;\s*if \(Math\.abs\(moved\) >= 1\) window\.scrollBy\(0, moved\);/);
  assert.doesNotMatch(pageHtml(), /scroll-behavior/);
});

test("feedback #68: a page opened by a link to a section shows first at that section", () => {
  const tabs = [...pageHtml().matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes('const SCROLL_KEY = "kb25.scroll"'));
  assert.ok(tabs);
  // Opened by a link (or into a new tab) at a section, but not at a note,
  // which NOTES_SCRIPT opens where it is; Back, Forward and a reload keep the
  // browser's own restore.
  assert.match(tabs, /const toSection = navType\(\) === "navigate" && location\.hash\.length > 1 && !\/\^#\(note-\|find=\)\/\.test\(location\.hash\);/);
  // Out of sight like a page put back where it was read, then taken to the
  // section the way the browser would take it: below the tab strip and the
  // heading's margin, both of which scrollIntoView honours.
  assert.match(tabs, /if \(toSection\) \{\s*section = findSection\(\);\s*toTheSection\(\);\s*reached = true;\s*\} else \{\s*window\.scrollTo\(0, target\);/);
  assert.match(tabs, /if \(section && section\.isConnected\) section\.scrollIntoView\(\{ block: "start" \}\);/);
  // Found as the browser finds it: as written, then percent-decoded.
  assert.match(tabs, /let el = document\.getElementById\(raw\);\s*if \(!el\) \{\s*try \{\s*el = document\.getElementById\(decodeURIComponent\(raw\)\);/);
  // And kept there while a diagram or image above it settles.
  assert.match(tabs, /if \(!placing\) return;[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*if \(section\) return toTheSection\(\);/);
});

test("feedback #50: the open page is not loaded again to show what it already shows", () => {
  const tabs = [...pageHtml().matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes('const SCROLL_KEY = "kb25.scroll"'));
  assert.ok(tabs);
  // A plain click on a link to it stays put; one to a section of it still goes.
  assert.match(tabs, /if \(event\.button !== 0 \|\| event\.metaKey \|\| event\.ctrlKey \|\| event\.shiftKey \|\| event\.altKey\) return;\s*const link = pageLink\(event\);/);
  assert.match(tabs, /if \(link\.href\.indexOf\("#"\) >= 0 \|\| pathOf\(link\.href\) !== here\) return;\s*event\.preventDefault\(\);/);
  // Back on it after a form that returns there, it is shown unfaded.
  assert.match(tabs, /const cameBack = document\.referrer === location\.href;/);
  assert.match(tabs, /const opened = \(navType\(\) === "navigate" \|\| navType\(\) === "back_forward"\) && !cameBack;/);
});

test("every page opened from another fades in, as one put back where it was read does", () => {
  const html = pageHtml();
  const tabs = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes('const SCROLL_KEY = "kb25.scroll"'));
  assert.ok(tabs);
  // Opened by a link, a tab, Back or Forward; never a reload.
  assert.match(tabs, /const arrive = \(\) => \{\s*if \(opened\) root\.classList\.add\("kb-arrived"\);\s*\};/);
  // At once for a view that keeps no place, and for a page opened afresh...
  assert.match(tabs, /if \(strip\.hasAttribute\("data-no-scroll-memory"\)\) \{\s*arrive\(\);\s*return;\s*\}/);
  assert.match(tabs, /if \(!placing\) \{\s*arrive\(\);\s*return;\s*\}/);
  // ...and only once it is in place for one put back where it was read.
  assert.match(tabs, /root\.classList\.remove\("kb-placing"\);\s*arrive\(\);/);
  assert.match(html, /html\.kb-arrived main,html\.kb-arrived \.toc\{animation:kb-fade-in \.14s ease-out\}/);
  assert.match(html, /html\.kb-arrived main,html\.kb-arrived \.toc\{animation:none\}/);
  assert.doesNotMatch(html, /kb-placed/);
});

test("tabs: a new tab shows up once its page has loaded, the strip sliding in for the second", () => {
  const tabs = [...pageHtml().matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes('const TABS_KEY = "kb25.tabs"'));
  assert.ok(tabs);
  // The page it was opened from is left as it was.
  assert.match(tabs, /if \(known\) draw\(""\);\s*else write\("sessionStorage", ARRIVAL_KEY, \{ url: path, tab: tab\.id, strip: before < 2 \}\);/);
  assert.match(tabs, /if \(shown && arrived && arrived\.strip\) \{\s*whenLoaded\(\(\) => showStrip\(true, true\), 2000\);/);
  // Only that change animates: a page loading with tabs open just has them.
  assert.match(tabs, /\} else \{\s*showStrip\(shown, false\);/);
  assert.match(pageHtml(), /html\.tabs-animate body\{transition:padding-top/);
  assert.doesNotMatch(pageHtml(), /\nbody\{[^}]*transition/);
  assert.match(pageHtml(), /\.tab\.is-new\{animation:tab-in [^}]*animation-play-state:paused\}\s*html\.tabs-loaded \.tab\.is-new\{animation-play-state:running\}/);
  assert.match(pageHtml(), /@media \(prefers-reduced-motion:reduce\)\{/);
});

/** The script in <head> that keeps the sidebar hidden from page to page. */
function sidebarStateScript(html: string): string {
  const head = html.slice(0, html.indexOf("</head>"));
  const script = [...head.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((m) => m[1])
    .find((s) => s.includes('"kb25.sidebar"'));
  assert.ok(script, "the sidebar's state script is in <head>, so it runs before the body paints");
  return script;
}

/**
 * Runs the sidebar's state script against a stand-in document and storage,
 * starting from `stored`, and returns a click to send, a pageshow to send
 * (`persisted` when the page is put back from the back/forward cache), the
 * storage, and what to look at.
 */
function sidebarRig(stored: string | null) {
  const store = new Map<string, string>(stored === null ? [] : [["kb25.sidebar", stored]]);
  const classes = new Set<string>();
  let onClick: ((event: object) => void) | null = null;
  const document = {
    documentElement: {
      classList: {
        add: (c: string) => void classes.add(c),
        toggle: (c: string, force?: boolean) =>
          (force ?? !classes.has(c)) ? (classes.add(c), true) : (classes.delete(c), false),
      },
    },
    addEventListener: (type: string, fn: (event: object) => void) => {
      if (type === "click") onClick = fn;
    },
  };
  let onPageshow: ((event: { persisted: boolean }) => void) | null = null;
  const window = {
    addEventListener: (type: string, fn: (event: { persisted: boolean }) => void) => {
      if (type === "pageshow") onPageshow = fn;
    },
  };
  const localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  new Function("window", "document", "localStorage", sidebarStateScript(layout(pageView())))(window, document, localStorage);
  const click = (onToggle: boolean) => {
    let prevented = false;
    const target = { closest: (sel: string) => (onToggle && sel === "[data-sidebar-toggle]" ? {} : null) };
    onClick?.({ target, preventDefault: () => (prevented = true) });
    return prevented;
  };
  const pageshow = (persisted: boolean) => onPageshow?.({ persisted });
  return { click, pageshow, store, hidden: () => classes.has("sidebar-hidden"), stored: () => store.get("kb25.sidebar") ?? null };
}

test("sidebar: hidden or shown by a button in its top row and one in the corner", () => {
  const views: Array<[string, string]> = [
    ["page", layout(pageView())],
    ["folder", folderLayout(folderView())],
    ["edit", editLayout(editView())],
    ["dashboard", dashboardLayout(dashboardView())],
  ];
  for (const [name, html] of views) {
    sidebarStateScript(html);
    assert.match(html, /<div class="sidebar-top">[\s\S]*?<button type="button" class="page-nav-button sidebar-toggle" data-sidebar-toggle aria-label="Hide sidebar"/, name);
    assert.match(html, /<div class="session-corner">\s*<button type="button" class="sidebar-show" data-sidebar-toggle aria-label="Show sidebar"/, name);
  }
  // The spaces page has no sidebar: its corner button stays out of sight there.
  assert.doesNotMatch(spacesLayout(spacesView()), /<aside class="sidebar">/);
  const css = layout(pageView());
  assert.match(css, /html\.sidebar-hidden \.sidebar\{display:none\}/);
  assert.match(css, /\.sidebar-show\{display:none\}\s*html\.sidebar-hidden body:has\(\.sidebar\) \.sidebar-show\{display:inline-flex\}/);
});

test("sidebar: the choice is kept from page to page, before the page paints", () => {
  const shown = sidebarRig(null);
  assert.equal(shown.hidden(), false);
  assert.equal(shown.click(false), false, "a click elsewhere is left alone");
  assert.equal(shown.hidden(), false);
  assert.equal(shown.click(true), true);
  assert.equal(shown.hidden(), true);
  assert.equal(shown.stored(), "hidden");
  shown.click(true);
  assert.equal(shown.hidden(), false);
  assert.equal(shown.stored(), null, "shown again, nothing is left stored");

  const hidden = sidebarRig("hidden");
  assert.equal(hidden.hidden(), true, "a page opened after hiding it starts hidden");
});

test("feedback #129: a page Back puts back has the sidebar as it was left since, not as it was", () => {
  const rig = sidebarRig(null);
  assert.equal(rig.hidden(), false);
  // Hidden on another page, then Back.
  rig.store.set("kb25.sidebar", "hidden");
  rig.pageshow(false);
  assert.equal(rig.hidden(), false, "a page that loads has taken the choice already");
  rig.pageshow(true);
  assert.equal(rig.hidden(), true);
  // Shown again elsewhere, and Back again.
  rig.store.delete("kb25.sidebar");
  rig.pageshow(true);
  assert.equal(rig.hidden(), false);
});

test("sidebar: half a screen keeps it beside the page, and the page beside the chat once it is hidden", () => {
  const css = layout(pageView());
  // The sidebar goes above the page only under 640px.
  assert.match(css, /@media\(max-width:640px\)\{\s*body\{flex-direction:column\}/);
  assert.match(css, /@media \(min-width:641px\)\{\s*html\.has-tabs \.sidebar\{/);
  assert.doesNotMatch(css, /@media\(max-width:780px\)\{\s*body\{flex-direction:column\}/);
  // The chat covers the page under 900px beside the sidebar, under 720px without it.
  assert.match(css, /@media \(max-width:900px\)\{\s*html:not\(\.sidebar-hidden\) body\.chat-open\{padding-right:0\}/);
  // Beside the sidebar, it covers the page and leaves the sidebar in sight.
  assert.match(css, /@media \(min-width:721px\) and \(max-width:900px\)\{\s*html:not\(\.sidebar-hidden\) \.chat-drawer\{width:auto; left:300px\}\s*\}/);
  assert.match(css, /@media \(max-width:720px\)\{\s*body\.chat-open\{padding-right:0\}[\s\S]*?\.chat-drawer\{width:100vw; border-left:0\}\s*\}/);
  assert.match(css, /@media \(max-width:720px\)\{body\.chat-open \.find-bar\{right:16px\}\}/);
});
