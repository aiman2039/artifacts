/**
 * The sandboxed-HTML escape hatch.
 *
 * An `html` block is rendered in an iframe with an opaque origin (no
 * `allow-same-origin`), so it cannot touch the app's cookies or storage. This
 * tiny script is injected into that document to give it a way back: it reports
 * its height and lets the HTML emit events to the agent via `canvas.emit()`.
 */

export const CANVAS_BRIDGE_SOURCE = `(function(){
  var post = function(m){ m.__canvas = true; parent.postMessage(m, "*"); };
  var lastHeight = 0;
  function measure(){
    var doc = document.documentElement;
    var h = Math.max(doc ? doc.scrollHeight : 0, document.body ? document.body.scrollHeight : 0);
    if (h && Math.abs(h - lastHeight) > 1) { lastHeight = h; post({ t: "resize", h: h }); }
  }
  window.canvas = {
    emit: function(name, data){ post({ t: "emit", name: String(name), data: data === undefined ? null : data }); },
    resize: measure
  };
  document.addEventListener("click", function(e){
    var el = e.target;
    while (el && el.tagName !== "A") el = el.parentElement;
    if (el && el.getAttribute("target") !== "_blank") { el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener noreferrer"); }
  }, true);
  window.addEventListener("load", function(){
    measure();
    if (window.ResizeObserver) { new ResizeObserver(measure).observe(document.documentElement); }
    post({ t: "ready" });
  });
  window.addEventListener("message", function(e){
    if (e.data && e.data.__canvasHost === "measure") measure();
  });
})();`;

export type IframeToHost =
  | { __canvas: true; t: "emit"; name: string; data?: unknown }
  | { __canvas: true; t: "resize"; h: number }
  | { __canvas: true; t: "ready" };

/** Put the bridge before the document's own scripts, without breaking a doctype. */
export function injectBridge(html: string): string {
  const tag = `<script>${CANVAS_BRIDGE_SOURCE}<\/script>`;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + tag);
  if (/<body[^>]*>/i.test(html)) return html.replace(/<body[^>]*>/i, (m) => m + tag);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  if (doctype) return doctype[0] + tag + html.slice(doctype[0].length);
  return tag + html;
}

export function isIframeMessage(value: unknown): value is IframeToHost {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return v.__canvas === true && typeof v.t === "string";
}
