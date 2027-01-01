import type { Block } from "./blocks";

/**
 * Agent-only lint: advice for the model that draws, never shown to the reader
 * and never a reason to refuse a write. Every rule names a small mistake that
 * makes a canvas harder to read or breaks an interaction, and says what to do
 * instead. The score is 100 minus the weight of each violation, floored at 0.
 */

export type LintRule =
  | "empty-canvas"
  | "no-title"
  | "long-heading"
  | "duplicate-heading"
  | "long-text"
  | "markdown-structure"
  | "long-callout"
  | "filler-opener"
  | "unlabeled-code"
  | "long-code"
  | "empty-table"
  | "table-ragged"
  | "table-wide"
  | "chart-single-point"
  | "chart-too-many-slices"
  | "graph-duplicate-node"
  | "graph-dangling-edge"
  | "graph-isolated-node"
  | "many-prompts"
  | "html-large";

export type LintViolation = {
  rule: LintRule;
  /** The block the advice is about. Absent for page-level advice. */
  blockId?: string;
  message: string;
  suggestion: string;
};

export type LintReport = { score: number; violations: LintViolation[] };

const WEIGHT: Record<LintRule, number> = {
  "empty-canvas": 10,
  "no-title": 15,
  "long-heading": 4,
  "duplicate-heading": 10,
  "long-text": 12,
  "markdown-structure": 8,
  "long-callout": 8,
  "filler-opener": 5,
  "unlabeled-code": 4,
  "long-code": 6,
  "empty-table": 8,
  "table-ragged": 12,
  "table-wide": 6,
  "chart-single-point": 6,
  "chart-too-many-slices": 6,
  "graph-duplicate-node": 15,
  "graph-dangling-edge": 15,
  "graph-isolated-node": 4,
  "many-prompts": 10,
  "html-large": 8,
};

export const LINT = {
  /** A heading longer than this stops being readable at a glance. */
  maxHeading: 90,
  /** One text block above this many characters is a wall of text. */
  maxText: 1400,
  /** A callout is for the point, not the argument. */
  maxCallout: 600,
  /** A code block this long is a file, not a snippet. */
  maxCode: 12_000,
  /** Tables wider than this get cramped in the reading column. */
  maxColumns: 8,
  /** More slices than this and a pie stops being readable. */
  maxSlices: 7,
  /** Inline HTML above this is slow to render and hard to patch. */
  maxHtml: 100_000,
} as const;

const FILLER_OPENERS = [
  "let's dive in",
  "let’s dive in",
  "let's get started",
  "let’s get started",
  "here's a breakdown",
  "here is a breakdown",
  "here's the breakdown",
  "here’s a breakdown",
  "great question",
  "in conclusion",
  "to sum up",
  "as an ai",
  "i hope this helps",
  "sure!",
  "sure,",
  "certainly!",
  "certainly,",
  "of course!",
];

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

function list(items: string[], max = 4): string {
  const shown = items.slice(0, max).map((item) => `“${item}”`);
  return items.length > max ? `${shown.join(", ")} and ${items.length - max} more` : shown.join(", ");
}

/** What markdown inside a text block is doing that a real block should do. */
function embeddedStructure(markdown: string): string[] {
  const found: string[] = [];
  if (/^#{1,6}[ \t]+\S/m.test(markdown)) found.push("a markdown heading");
  if (/^```/m.test(markdown)) found.push("a fenced code block");
  if (/^[ \t]*\|.+\|[ \t]*\n[ \t]*\|[\s:|-]+\|[ \t]*(?:\n|$)/m.test(markdown)) found.push("a markdown table");
  return found;
}

function fillerOpener(markdown: string): string | null {
  const firstLine = markdown
    .split("\n")
    .map((line) => line.replace(/^[\s>#*_\-+]+/, "").trim())
    .find(Boolean);
  if (!firstLine) return null;
  const plain = firstLine.replace(/[*_`]/g, "").toLowerCase();
  const hit = FILLER_OPENERS.find((opener) => plain.startsWith(opener));
  return hit ? firstLine.slice(0, 48) : null;
}

function lintBlock(block: Block, out: LintViolation[]): void {
  switch (block.type) {
    case "heading": {
      if (block.text.length > LINT.maxHeading) {
        out.push({
          rule: "long-heading",
          blockId: block.id,
          message: `Heading is ${block.text.length} characters — too long to scan.`,
          suggestion: "Shorten the heading and move the detail into a text block underneath.",
        });
      }
      return;
    }
    case "text": {
      const chars = block.markdown.trim().length;
      if (chars > LINT.maxText) {
        out.push({
          rule: "long-text",
          blockId: block.id,
          message: `Text block is ${chars} characters — a wall of text.`,
          suggestion: "Split it into two or three text blocks with a heading, or use steps/table/chart for the structure. One idea per block.",
        });
      }
      const embedded = embeddedStructure(block.markdown);
      if (embedded.length > 0) {
        out.push({
          rule: "markdown-structure",
          blockId: block.id,
          message: `This text block embeds ${embedded.join(", ")} as markdown.`,
          suggestion: "Use the matching block type (heading, code, table) — it renders properly and can be updated on its own.",
        });
      }
      const opener = fillerOpener(block.markdown);
      if (opener) {
        out.push({
          rule: "filler-opener",
          blockId: block.id,
          message: `Opens with filler: “${clip(opener, 40)}”.`,
          suggestion: "Start with the point itself; delete the opener and keep the sentence.",
        });
      }
      return;
    }
    case "callout": {
      const chars = block.markdown.trim().length;
      if (chars > LINT.maxCallout) {
        out.push({
          rule: "long-callout",
          blockId: block.id,
          message: `Callout is ${chars} characters — callouts are for the point, not the argument.`,
          suggestion: "Keep the callout to a sentence or two and move the rest into a text block.",
        });
      }
      const opener = fillerOpener(block.markdown);
      if (opener) {
        out.push({
          rule: "filler-opener",
          blockId: block.id,
          message: `Opens with filler: “${clip(opener, 40)}”.`,
          suggestion: "Start with the point itself; delete the opener and keep the sentence.",
        });
      }
      return;
    }
    case "code": {
      if (!block.language) {
        out.push({
          rule: "unlabeled-code",
          blockId: block.id,
          message: "Code block has no language.",
          suggestion: 'Add `language: "ts"` (or bash, json, python…) so it highlights and the reader knows what it is.',
        });
      }
      if (block.code.length > LINT.maxCode) {
        out.push({
          rule: "long-code",
          blockId: block.id,
          message: `Code block is ${block.code.length} characters — a whole file.`,
          suggestion: "Show only the part that matters, and name it with filename/caption. Split the rest into separate blocks.",
        });
      }
      return;
    }
    case "table": {
      if (block.rows.length === 0) {
        out.push({
          rule: "empty-table",
          blockId: block.id,
          message: "Table has no rows.",
          suggestion: "Add the rows, or remove the table.",
        });
      }
      if (block.columns.length > LINT.maxColumns) {
        out.push({
          rule: "table-wide",
          blockId: block.id,
          message: `Table has ${block.columns.length} columns — too cramped to read.`,
          suggestion: "Keep to about six columns: split it into two tables or drop what the reader does not need.",
        });
      }
      const keys = new Set(block.columns.map((column) => column.key));
      const stray = new Set<string>();
      let unmatched = 0;
      for (const row of block.rows) {
        const rowKeys = Object.keys(row);
        if (!rowKeys.some((key) => keys.has(key))) unmatched += 1;
        for (const key of rowKeys) if (!keys.has(key)) stray.add(key);
      }
      if (stray.size > 0 || unmatched > 0) {
        const parts: string[] = [];
        if (stray.size > 0) parts.push(`use keys that are not columns: ${list([...stray])}`);
        if (unmatched > 0) parts.push(`leave ${unmatched} row${unmatched === 1 ? "" : "s"} matching no column`);
        out.push({
          rule: "table-ragged",
          blockId: block.id,
          message: `Some rows ${parts.join("; ")}.`,
          suggestion: `Row keys must be column keys: ${block.columns.map((column) => column.key).join(", ")}.`,
        });
      }
      return;
    }
    case "chart": {
      if ((block.kind === "line" || block.kind === "area") && block.data.length < 2) {
        out.push({
          rule: "chart-single-point",
          blockId: block.id,
          message: `A ${block.kind} chart with ${block.data.length} point has no shape.`,
          suggestion: "Add more points, or show a single value as a stats block.",
        });
      }
      if (block.kind === "pie" && block.data.length > LINT.maxSlices) {
        out.push({
          rule: "chart-too-many-slices",
          blockId: block.id,
          message: `Pie chart has ${block.data.length} slices — too many to compare.`,
          suggestion: "Group the smallest into “Other”, or use a bar chart.",
        });
      }
      return;
    }
    case "graph": {
      const ids = new Set<string>();
      const duplicates = new Set<string>();
      for (const node of block.nodes) {
        if (ids.has(node.id)) duplicates.add(node.id);
        ids.add(node.id);
      }
      if (duplicates.size > 0) {
        out.push({
          rule: "graph-duplicate-node",
          blockId: block.id,
          message: `Node id repeated: ${list([...duplicates])}.`,
          suggestion: "Node ids must be unique — edges and clicks target nodes by id.",
        });
      }
      const dangling = block.edges.filter((edge) => !ids.has(edge.from) || !ids.has(edge.to));
      if (dangling.length > 0) {
        const names = dangling.map((edge) => `${edge.from} → ${edge.to}`);
        out.push({
          rule: "graph-dangling-edge",
          blockId: block.id,
          message: `${dangling.length} edge${dangling.length === 1 ? "" : "s"} name a node that does not exist: ${list(names, 3)}.`,
          suggestion: `Both ends of an edge must be node ids: ${list([...ids], 8)}.`,
        });
      }
      if (block.edges.length > 0) {
        const connected = new Set<string>();
        for (const edge of block.edges) {
          connected.add(edge.from);
          connected.add(edge.to);
        }
        const isolated = block.nodes.map((node) => node.id).filter((id) => !connected.has(id));
        if (isolated.length > 0) {
          out.push({
            rule: "graph-isolated-node",
            blockId: block.id,
            message: `Node${isolated.length === 1 ? "" : "s"} with no edge: ${list(isolated)}.`,
            suggestion: "Connect them to the flow, or remove them if they are not part of it.",
          });
        }
      }
      return;
    }
    case "html": {
      if (block.html.length > LINT.maxHtml) {
        out.push({
          rule: "html-large",
          blockId: block.id,
          message: `HTML block is ${Math.round(block.html.length / 1000)} KB.`,
          suggestion: "Use native blocks when one fits; html is a last resort and is slow to render and update.",
        });
      }
      return;
    }
    default:
      return;
  }
}

/**
 * Check a page (or a draft of blocks) against the block rules.
 * Drafts skip the page-level checks: a draft may be a fragment to append.
 */
export function lintCanvas(doc: { title?: string; blocks: Block[] }, options: { draft?: boolean } = {}): LintReport {
  const { blocks } = doc;
  const violations: LintViolation[] = [];

  if (!options.draft) {
    if (blocks.length === 0) {
      violations.push({
        rule: "empty-canvas",
        message: "Nothing is on the canvas yet.",
        suggestion: "Draw the page with canvas_show — a heading and a few blocks beat an empty canvas.",
      });
    } else {
      const first = blocks[0];
      const hasHeading = blocks.some((block) => block.type === "heading" && (block.level ?? 1) === 1);
      const titled = (doc.title ?? "").trim().length > 0 || hasHeading || first?.type === "heading";
      if (!titled) {
        violations.push({
          rule: "no-title",
          message: "This canvas has no title.",
          suggestion: "Start with a level-1 heading block, or pass `title` to canvas_show so the page and tab are named.",
        });
      }
    }
  }

  const headings = new Map<string, string>();
  for (const block of blocks) {
    if (block.type === "heading") {
      const key = block.text.trim().toLowerCase();
      const earlier = headings.get(key);
      if (earlier !== undefined) {
        violations.push({
          rule: "duplicate-heading",
          blockId: block.id,
          message: `Heading “${clip(block.text, 50)}” repeats the one in block “${earlier}”.`,
          suggestion: "Use one heading per section, or make the repeat a level-3 subheading or a text block.",
        });
      } else {
        headings.set(key, block.id);
      }
    }
    lintBlock(block, violations);
  }

  const prompts = blocks.filter(
    (block) => block.type === "options" || block.type === "form" || block.type === "actions",
  );
  if (prompts.length > 1) {
    violations.push({
      rule: "many-prompts",
      message: `The page has ${prompts.length} questions at once: ${list(prompts.map((block) => block.id))}.`,
      suggestion: "Ask one thing at a time — remove or replace the earlier question before asking the next.",
    });
  }

  const penalty = violations.reduce((sum, violation) => sum + WEIGHT[violation.rule], 0);
  return { score: Math.max(0, 100 - penalty), violations };
}
