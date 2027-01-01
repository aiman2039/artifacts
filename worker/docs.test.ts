import { describe, expect, it } from "vitest";
import { BOOTSTRAP_INSTRUCTIONS, CANVAS_INSTRUCTIONS, llmsFullTxt, llmsTxt } from "./docs";
import { CANVAS_SKILL } from "../shared/skill";

describe("agent docs", () => {
  it("llms.txt links the endpoints on the origin that served it", () => {
    const doc = llmsTxt("https://canvas.example.com");
    expect(doc).toContain("https://canvas.example.com/mcp");
    expect(doc).toContain("https://canvas.example.com/llms-full.txt");
    expect(doc).toContain("https://canvas.example.com/skill.md");
    expect(doc).not.toContain("localhost");
  });

  it("llms.txt names every tool and every block type", () => {
    const doc = llmsTxt("https://x.test");
    for (const tool of [
      "canvas_create",
      "canvas_connect",
      "canvas_read",
      "canvas_show",
      "canvas_append",
      "canvas_update",
      "canvas_remove",
      "canvas_clear",
      "canvas_status",
      "canvas_ask",
      "canvas_wait",
      "canvas_undo",
      "canvas_share",
      "canvas_lint",
    ]) {
      expect(doc, tool).toContain(tool);
    }
    for (const type of ["heading", "graph", "html", "options", "form", "actions", "steps", "progress", "divider"]) {
      expect(doc, type).toContain(`\`${type}\``);
    }
  });

  it("the full text is the skill plus this deployment's endpoints", () => {
    const full = llmsFullTxt("https://x.test");
    expect(full).toContain(CANVAS_SKILL.trim());
    expect(full).toContain("https://x.test/mcp");
  });

  it("the skill has the frontmatter an agent needs to pick it", () => {
    expect(CANVAS_SKILL.startsWith("---\n")).toBe(true);
    expect(CANVAS_SKILL).toContain("name: canvas");
    expect(CANVAS_SKILL).toMatch(/description: .{40,}/);
  });

  it("the MCP instructions point at the next call, not at a feature list", () => {
    expect(BOOTSTRAP_INSTRUCTIONS).toContain("canvas_create");
    expect(BOOTSTRAP_INSTRUCTIONS).toContain("canvas_connect");
    expect(CANVAS_INSTRUCTIONS).toContain("canvas_help");
    expect(CANVAS_INSTRUCTIONS).toContain("canvas_status");
  });
});
