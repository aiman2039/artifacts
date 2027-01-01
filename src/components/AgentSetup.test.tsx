// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentSetup } from "./AgentSetup";

/**
 * The connect panel is instructions only: one command connects the machine by
 * email, one hands this canvas to an agent. No key, no connect button.
 */
describe("AgentSetup", () => {
  it("shows the connect and agent commands and no secret or connect button", () => {
    const html = renderToStaticMarkup(<AgentSetup canvasId="c_testcanvas" origin="https://example.test" />);
    expect(html).toContain("npx -y artifacts connect --host https://example.test");
    expect(html).toContain("npx -y artifacts mcp --canvas c_testcanvas");
    expect(html).toContain("claude mcp add artifacts --");
    expect(html).toContain("~/.artifacts/credentials.json");
    expect(html).not.toContain("Create connect code");
    expect(html).not.toContain("?key=");
  });
});
