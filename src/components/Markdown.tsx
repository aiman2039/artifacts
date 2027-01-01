import { useMemo } from "react";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { cx } from "../lib/format";

marked.setOptions({ gfm: true, breaks: true });

/**
 * Agent text is untrusted, so it goes through DOMPurify before it touches the
 * page. Nothing here can run script or reach outside the document.
 */
export function Markdown({ children, className }: { children: string; className?: string }) {
  const html = useMemo(() => {
    const raw = marked.parse(children, { async: false }) as string;
    return DOMPurify.sanitize(raw, { USE_PROFILES: { html: true } });
  }, [children]);

  return (
    <div
      className={cx("agent-markdown prose prose-invert max-w-none prose-p:my-2 prose-headings:mt-4", className)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
