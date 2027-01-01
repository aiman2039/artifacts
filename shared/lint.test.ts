import { describe, expect, it } from "vitest";
import type { Block } from "./blocks";
import { lintCanvas } from "./lint";

const clean: Block[] = [
  { id: "h", type: "heading", text: "Q3 report", level: 1 },
  { id: "intro", type: "text", markdown: "Revenue grew 12% quarter over quarter." },
  { id: "nums", type: "stats", items: [{ label: "Revenue", value: "$4.2M" }, { label: "Churn", value: "1.8%" }] },
  {
    id: "tbl",
    type: "table",
    columns: [{ key: "plan", label: "Plan" }, { key: "mrr", label: "MRR" }],
    rows: [{ plan: "Pro", mrr: 1200 }, { plan: "Team", mrr: 4800 }],
  },
  { id: "chart", type: "chart", kind: "bar", data: [{ label: "Jul", value: 3 }, { label: "Aug", value: 4 }, { label: "Sep", value: 5 }] },
  { id: "code", type: "code", code: "const total = sum(values);", language: "ts" },
  { id: "flow", type: "graph", nodes: [{ id: "a", label: "Start" }, { id: "b", label: "Done" }], edges: [{ from: "a", to: "b" }] },
];

function rules(blocks: Block[], title = ""): string[] {
  return lintCanvas({ title, blocks }).violations.map((violation) => violation.rule);
}

describe("lintCanvas", () => {
  it("passes a clean page with a perfect score", () => {
    const report = lintCanvas({ title: "Q3 report", blocks: clean });
    expect(report.violations).toEqual([]);
    expect(report.score).toBe(100);
  });

  it("accepts a page titled by its first heading without a doc title", () => {
    expect(rules(clean)).toEqual([]);
  });

  it("asks for a title when the page has none", () => {
    const report = lintCanvas({ title: "", blocks: [{ id: "p", type: "text", markdown: "A short note." }] });
    expect(report.violations.map((v) => v.rule)).toEqual(["no-title"]);
    expect(report.score).toBeLessThan(100);
  });

  it("reports an empty canvas", () => {
    const report = lintCanvas({ title: "", blocks: [] });
    expect(report.violations.map((v) => v.rule)).toEqual(["empty-canvas"]);
  });

  it("skips page-level rules for drafts", () => {
    const report = lintCanvas({ blocks: [{ id: "p", type: "text", markdown: "A fragment to append." }] }, { draft: true });
    expect(report.violations).toEqual([]);
    expect(report.score).toBe(100);
  });

  it("flags a heading that is too long, and repeated headings", () => {
    const long = "A ".repeat(60).trim();
    expect(rules([{ id: "h", type: "heading", text: long }])).toContain("long-heading");
    const dup = rules([
      { id: "h1", type: "heading", text: "Findings" },
      { id: "h2", type: "heading", text: " findings " },
    ]);
    expect(dup).toEqual(["duplicate-heading"]);
  });

  it("flags a wall of text and markdown that should be blocks", () => {
    expect(rules([{ id: "h", type: "heading", text: "T" }, { id: "p", type: "text", markdown: "word ".repeat(300) }])).toContain("long-text");
    expect(rules([{ id: "h", type: "heading", text: "T" }, { id: "p", type: "text", markdown: "# Not a heading block" }])).toContain("markdown-structure");
    expect(rules([{ id: "h", type: "heading", text: "T" }, { id: "p", type: "text", markdown: "```js\n1\n```" }])).toContain("markdown-structure");
    expect(
      rules([{ id: "h", type: "heading", text: "T" }, { id: "p", type: "text", markdown: "| a | b |\n| - | - |\n| 1 | 2 |" }]),
    ).toContain("markdown-structure");
  });

  it("flags filler openers and overlong callouts", () => {
    const opener = rules([{ id: "h", type: "heading", text: "T" }, { id: "p", type: "text", markdown: "Let's dive in. The API is slow." }]);
    expect(opener).toEqual(["filler-opener"]);
    expect(rules([{ id: "h", type: "heading", text: "T" }, { id: "c", type: "callout", markdown: "x".repeat(700) }])).toContain("long-callout");
  });

  it("flags code without a language and code that is a whole file", () => {
    expect(rules([{ id: "h", type: "heading", text: "T" }, { id: "c", type: "code", code: "echo hi" }])).toEqual(["unlabeled-code"]);
    expect(
      rules([{ id: "h", type: "heading", text: "T" }, { id: "c", type: "code", code: "x".repeat(13_000), language: "txt" }]),
    ).toEqual(["long-code"]);
  });

  it("flags table problems: empty, ragged keys, too wide", () => {
    const head: Block = { id: "h", type: "heading", text: "T" };
    expect(rules([head, { id: "t", type: "table", columns: [{ key: "a", label: "A" }], rows: [] }])).toEqual(["empty-table"]);

    const ragged = lintCanvas({
      title: "T",
      blocks: [head, { id: "t", type: "table", columns: [{ key: "a", label: "A" }, { key: "b", label: "B" }], rows: [{ a: 1, c: 2 }, { zzz: 1 }] }],
    });
    const violation = ragged.violations.find((v) => v.rule === "table-ragged");
    expect(violation?.blockId).toBe("t");
    expect(violation?.message).toContain("c");
    expect(violation?.suggestion).toContain("a, b");

    const wide: Block = {
      id: "w",
      type: "table",
      columns: Array.from({ length: 9 }, (_, i) => ({ key: `k${i}`, label: `K${i}` })),
      rows: [{ k0: 1 }],
    };
    expect(rules([head, wide])).toContain("table-wide");
  });

  it("flags chart shapes that do not work", () => {
    const head: Block = { id: "h", type: "heading", text: "T" };
    expect(rules([head, { id: "c", type: "chart", kind: "line", data: [{ label: "only", value: 1 }] }])).toEqual(["chart-single-point"]);
    expect(
      rules([
        head,
        { id: "c", type: "chart", kind: "pie", data: Array.from({ length: 8 }, (_, i) => ({ label: `s${i}`, value: i + 1 })) },
      ]),
    ).toEqual(["chart-too-many-slices"]);
  });

  it("flags graph problems: duplicate ids, dangling edges, isolated nodes", () => {
    const head: Block = { id: "h", type: "heading", text: "T" };
    expect(
      rules([head, { id: "g", type: "graph", nodes: [{ id: "a", label: "A" }, { id: "a", label: "Again" }], edges: [] }]),
    ).toEqual(["graph-duplicate-node"]);

    const dangling = lintCanvas({
      title: "T",
      blocks: [head, { id: "g", type: "graph", nodes: [{ id: "a", label: "A" }], edges: [{ from: "a", to: "ghost" }] }],
    });
    const violation = dangling.violations.find((v) => v.rule === "graph-dangling-edge");
    expect(violation?.message).toContain("a → ghost");
    expect(violation?.suggestion).toContain("a");

    expect(
      rules([
        head,
        {
          id: "g",
          type: "graph",
          nodes: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "orphan", label: "Orphan" }],
          edges: [{ from: "a", to: "b" }],
        },
      ]),
    ).toEqual(["graph-isolated-node"]);
  });

  it("flags several questions asked at once", () => {
    const head: Block = { id: "h", type: "heading", text: "T" };
    const ask = (id: string): Block => ({ id, type: "options", prompt: "Pick one", choices: [{ id: "a", label: "A" }, { id: "b", label: "B" }] });
    expect(rules([head, ask("q1"), ask("q2")])).toEqual(["many-prompts"]);
  });

  it("flags oversized html", () => {
    expect(rules([{ id: "h", type: "heading", text: "T" }, { id: "w", type: "html", html: "x".repeat(100_001) }])).toEqual(["html-large"]);
  });

  it("never drops below zero and always explains what to do next", () => {
    const report = lintCanvas({
      title: "",
      blocks: [
        { id: "a", type: "text", markdown: "Let's dive in. " + "word ".repeat(400) },
        { id: "b", type: "code", code: "x".repeat(13_000) },
        { id: "c", type: "chart", kind: "pie", data: Array.from({ length: 10 }, (_, i) => ({ label: `s${i}`, value: i })) },
        { id: "d", type: "graph", nodes: [{ id: "n", label: "N" }, { id: "n", label: "N" }], edges: [{ from: "n", to: "missing" }] },
        { id: "e", type: "html", html: "x".repeat(100_001) },
        { id: "f", type: "table", columns: [{ key: "a", label: "A" }], rows: [] },
        { id: "g", type: "text", markdown: "Here's a breakdown. " + "word ".repeat(400) },
        { id: "h", type: "html", html: "<div>" + "x".repeat(100_001) + "</div>" },
      ],
    });
    expect(report.score).toBe(0);
    expect(report.violations.length).toBeGreaterThan(5);
    for (const violation of report.violations) {
      expect(violation.message.length).toBeGreaterThan(0);
      expect(violation.suggestion.length).toBeGreaterThan(0);
    }
  });
});
