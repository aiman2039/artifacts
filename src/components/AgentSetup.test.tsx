// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentSetup } from "./AgentSetup";

/**
 * The agent panel is the one place the canvas key could leak into the page by
 * accident. By default it must offer a connect code and leave the key out of
 * the markup entirely.
 */
describe("AgentSetup", () => {
  it("offers connect codes and keeps the canvas key out of the default markup", () => {
    const html = renderToStaticMarkup(
      <AgentSetup canvasId="c_testcanvas" canvasKey="k_secret_key_value" origin="https://example.test" />,
    );
    expect(html).toContain("Create connect code");
    expect(html).toContain("Can draw");
    expect(html).toContain("Read &amp; answer");
    expect(html).toContain("expires in 4 hours");
    expect(html).not.toContain("k_secret_key_value");
    expect(html).not.toContain("?key=");
  });
});
