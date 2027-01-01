import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { copyText } from "../lib/format";

export function CodeBlock({
  code,
  language,
  filename,
  caption,
}: {
  code: string;
  language?: string;
  filename?: string;
  caption?: string;
}) {
  const [copied, setCopied] = useState(false);
  const lines = code.replace(/\n$/, "").split("\n");

  return (
    <figure className="overflow-hidden rounded-2xl border border-white/10 bg-black/50">
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] bg-white/[0.02] px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2 text-xs text-zinc-500">
          <span className="flex gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-white/10" />
            <span className="h-2.5 w-2.5 rounded-full bg-white/10" />
            <span className="h-2.5 w-2.5 rounded-full bg-white/10" />
          </span>
          {filename ? <span className="truncate font-mono text-zinc-400">{filename}</span> : null}
          {language ? <span className="shrink-0 rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] uppercase">{language}</span> : null}
        </div>
        <button
          type="button"
          onClick={async () => {
            if (await copyText(code)) {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-zinc-400 transition hover:bg-white/[0.08] hover:text-zinc-100"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto px-4 py-3 text-[13px] leading-relaxed">
        <code className="font-mono text-zinc-200">
          {lines.map((line, i) => (
            <div key={i} className="flex">
              <span className="mr-4 w-8 shrink-0 select-none text-right text-zinc-600">{i + 1}</span>
              <span className="whitespace-pre">{line || " "}</span>
            </div>
          ))}
        </code>
      </pre>
      {caption ? <figcaption className="border-t border-white/[0.07] px-4 py-2 text-xs text-zinc-500">{caption}</figcaption> : null}
    </figure>
  );
}
