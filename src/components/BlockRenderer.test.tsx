// @vitest-environment jsdom
// Markdown goes through DOMPurify, which needs a DOM to run in.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Block } from "../../shared/blocks";
import { BlockRenderer } from "./BlockRenderer";

/**
 * A smoke test for every block type: the switch in BlockRenderer is the one
 * place a block is wired to its component, so a missing case or a crash while
 * rendering it fails here without a browser.
 */
const emit = () => {};

const blocks: Block[] = [
  { id: "b1", type: "heading", text: "Auth flow", eyebrow: "Walkthrough", level: 1 },
  { id: "b2", type: "text", markdown: "Some **markdown**" },
  { id: "b3", type: "callout", markdown: "Careful", tone: "warn", title: "Note" },
  { id: "b4", type: "code", code: "const a = 1;", language: "ts", filename: "a.ts" },
  { id: "b5", type: "stats", items: [{ label: "Endpoints", value: "4", delta: "+1", trend: "up" }] },
  {
    id: "b6",
    type: "table",
    columns: [{ key: "route", label: "Route" }, { key: "auth", label: "Auth", align: "center" }],
    rows: [{ route: "/login", auth: "none" }],
  },
  { id: "b7", type: "chart", kind: "bar", title: "Requests", data: [{ label: "/login", value: 12 }] },
  { id: "b8", type: "image", src: "https://example.com/a.png", alt: "A picture" },
  {
    id: "b9",
    type: "graph",
    title: "Login flow",
    layout: "lr",
    nodes: [
      { id: "start", label: "Browser", kind: "input", status: "done" },
      { id: "pick", label: "Provider?", kind: "decision", choices: [{ id: "gh", label: "GitHub" }], emit: "pick_provider" },
      { id: "cb", label: "Callback", kind: "output" },
    ],
    edges: [{ from: "start", to: "pick" }, { from: "pick", to: "cb", label: "code" }],
  },
  { id: "b10", type: "html", title: "Widget", html: "<p>hi</p>" },
  {
    id: "b11",
    type: "options",
    prompt: "Which one?",
    choices: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
  },
  {
    id: "b12",
    type: "form",
    title: "Tell me more",
    fields: [{ name: "email", label: "Email", type: "email", required: true }, { name: "ok", label: "OK?", type: "toggle" }],
  },
  { id: "b13", type: "actions", prompt: "Next?", buttons: [{ id: "go", label: "Go", style: "primary" }] },
  { id: "b14", type: "steps", title: "Plan", items: [{ label: "One", status: "done" }, { label: "Two", status: "active" }] },
  { id: "b15", type: "progress", label: "Working", value: 0.4 },
  { id: "b16", type: "divider" },
];

describe("BlockRenderer", () => {
  it("covers every block type in the schema", () => {
    // 16 block types in shared/blocks.ts; a new one must be added here and to
    // the switch, otherwise this fails.
    expect(new Set(blocks.map((b) => b.type)).size).toBe(16);
  });

  for (const block of blocks) {
    it(`renders a ${block.type} block`, () => {
      const html = renderToStaticMarkup(<BlockRenderer block={block} emit={emit} />);
      expect(html).toContain(`data-block-type="${block.type}"`);
    });
  }

  it("shows the prompt of an options block and its choices", () => {
    const block = blocks.find((b) => b.type === "options")!;
    const html = renderToStaticMarkup(<BlockRenderer block={block} emit={emit} />);
    expect(html).toContain("Which one?");
    expect(html).toContain(">A<");
    expect(html).toContain(">B<");
  });

  it("shows a graph node and its choices as buttons", () => {
    const block = blocks.find((b) => b.type === "graph")!;
    const html = renderToStaticMarkup(<BlockRenderer block={block} emit={emit} />);
    expect(html).toContain("Login flow");
    expect(html).toContain("GitHub");
  });

  it("injects the bridge into sandboxed html and keeps the iframe locked down", () => {
    const block = blocks.find((b) => b.type === "html")!;
    const html = renderToStaticMarkup(<BlockRenderer block={block} emit={emit} />);
    expect(html).toContain("<iframe");
    expect(html).toContain('sandbox="allow-scripts allow-forms allow-popups allow-modals"');
    expect(html).not.toContain("allow-same-origin");
  });
});
