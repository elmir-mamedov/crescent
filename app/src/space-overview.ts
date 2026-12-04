/**
 * What a space holds, for the Dashboards hub to open with: its pages, the
 * Mermaid diagrams they draw, the images and widgets in its `_assets`, its
 * open tasks and its labelled pages. Its images are the gallery's
 * (`listImages`), and its pages `countPages`.
 */
import { isWidgetName } from "./assets.js";
import { countPages, flatten, type Content, type PageNode } from "./content.js";
import { assetFiles, listImages } from "./gallery.js";
import { filterLabelled, knownLabels, loadLabelSet } from "./labels.js";
import { countDiagrams } from "./markdown.js";
import { parseNotes } from "./notes.js";
import { mapWithConcurrency } from "./search.js";

/** One space's numbers, as the Dashboards hub shows them. */
export interface SpaceStats {
  /** Its pages, the home page and folders left out. */
  pages: number;
  /** The Mermaid diagrams its pages draw, the home page's included. */
  diagrams: number;
  images: number;
  widgets: number;
  /** Task notes left on its pages: the Open tasks report's count. */
  tasks: number;
  /** Pages carrying at least one label: the Labels report's count. */
  labelledPages: number;
  /** Labels in its palette, and those its pages carry that the palette lacks. */
  labels: number;
}

/**
 * A space's numbers, read from `top`, the KB's tree as `Content.tree` returns
 * it: whether an archived page, and its diagrams and tasks, count is decided by
 * the filter that tree was walked with. A space not in it has no pages, though
 * its `_assets` still count. One tree serves every space, so the hub for all
 * of them walks the KB once.
 */
export async function spaceStats(content: Content, spaceKey: string, top: readonly PageNode[]): Promise<SpaceStats> {
  const space = top.find((node) => node.slug === spaceKey);
  const nodes = space ? flatten([space]) : [];
  const [bodies, images, widgets, labelSet] = await Promise.all([
    countBodies(content, nodes),
    listImages(content, spaceKey),
    countWidgets(content, spaceKey),
    loadLabelSet(content, spaceKey),
  ]);
  return {
    pages: countPages(space?.children ?? []),
    diagrams: bodies.diagrams,
    images: images.length,
    widgets,
    tasks: bodies.tasks,
    labelledPages: filterLabelled(nodes, []).length,
    labels: knownLabels(labelSet, nodes).length,
  };
}

/**
 * How many Mermaid diagrams and task notes the given pages hold between them,
 * reading each page once. A folder has no body to hold either, and a page that
 * cannot be read holds none, as the tasks report skips it too.
 */
async function countBodies(
  content: Content,
  nodes: readonly PageNode[]
): Promise<{ diagrams: number; tasks: number }> {
  const counts = await mapWithConcurrency([...nodes], 32, async (node) => {
    if (node.isFolder) return { diagrams: 0, tasks: 0 };
    try {
      const page = await content.load(node.slug);
      if (!page) return { diagrams: 0, tasks: 0 };
      return {
        diagrams: countDiagrams(page.body),
        tasks: parseNotes(page.body).filter((note) => note.kind === "task").length,
      };
    } catch {
      return { diagrams: 0, tasks: 0 };
    }
  });
  return counts.reduce(
    (sum, count) => ({ diagrams: sum.diagrams + count.diagrams, tasks: sum.tasks + count.tasks }),
    { diagrams: 0, tasks: 0 }
  );
}

/**
 * How many widgets a space has: the HTML files in its `_assets`, subfolders
 * included, shown on a page or not, the way the gallery counts its images.
 */
export async function countWidgets(content: Content, spaceKey: string): Promise<number> {
  return (await assetFiles(content, spaceKey, isWidgetName)).length;
}
