import { Check, CircleAlert, CircleCheck, CircleDot, Info, TriangleAlert, XCircle } from "lucide-react";
import type { BlockOf } from "../../shared/blocks";
import { cx } from "../lib/format";
import { Markdown } from "./Markdown";

export function HeadingBlock({ block }: { block: BlockOf<"heading"> }) {
  const level = block.level ?? 2;
  const size = level === 1 ? "text-3xl sm:text-4xl" : level === 2 ? "text-2xl" : "text-lg";
  return (
    <div>
      {block.eyebrow ? (
        <div className="mb-1.5 text-[11px] font-semibold tracking-[0.16em] text-indigo-300/80 uppercase">{block.eyebrow}</div>
      ) : null}
      <div className={cx("font-semibold tracking-tight text-white", size)}>{block.text}</div>
    </div>
  );
}

export function TextBlock({ block }: { block: BlockOf<"text"> }) {
  return <Markdown className="text-[15px] leading-relaxed">{block.markdown}</Markdown>;
}

const CALLOUT_TONES = {
  info: { border: "border-sky-400/25", bg: "bg-sky-500/[0.07]", text: "text-sky-200", Icon: Info },
  success: { border: "border-emerald-400/25", bg: "bg-emerald-500/[0.07]", text: "text-emerald-200", Icon: CircleCheck },
  warn: { border: "border-amber-400/25", bg: "bg-amber-500/[0.07]", text: "text-amber-100", Icon: TriangleAlert },
  danger: { border: "border-rose-400/25", bg: "bg-rose-500/[0.07]", text: "text-rose-200", Icon: CircleAlert },
} as const;

export function CalloutBlock({ block }: { block: BlockOf<"callout"> }) {
  const tone = CALLOUT_TONES[block.tone ?? "info"];
  const { Icon } = tone;
  return (
    <div className={cx("flex gap-3 rounded-2xl border p-4", tone.border, tone.bg)}>
      <Icon className={cx("mt-0.5 h-5 w-5 shrink-0", tone.text)} />
      <div className="min-w-0 flex-1">
        {block.title ? <div className={cx("mb-1 text-sm font-semibold", tone.text)}>{block.title}</div> : null}
        <Markdown className="text-[14.5px] leading-relaxed">{block.markdown}</Markdown>
      </div>
    </div>
  );
}

export function StatsBlock({ block }: { block: BlockOf<"stats"> }) {
  return (
    <div className={cx("grid gap-3", block.items.length === 1 ? "grid-cols-1" : block.items.length === 2 ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3")}>
      {block.items.map((item, i) => (
        <div key={`${item.label}-${i}`} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="text-[11px] font-medium tracking-wide text-zinc-500 uppercase">{item.label}</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-white">{item.value}</span>
            {item.delta ? (
              <span
                className={cx(
                  "text-xs font-medium",
                  item.trend === "down" ? "text-rose-300" : item.trend === "flat" ? "text-zinc-400" : "text-emerald-300",
                )}
              >
                {item.delta}
              </span>
            ) : null}
          </div>
          {item.hint ? <div className="mt-1 text-xs text-zinc-500">{item.hint}</div> : null}
        </div>
      ))}
    </div>
  );
}

export function TableBlock({ block }: { block: BlockOf<"table"> }) {
  return (
    <figure className="overflow-hidden rounded-2xl border border-white/10">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="bg-white/[0.04]">
              {block.columns.map((column) => (
                <th
                  key={column.key}
                  className={cx(
                    "px-4 py-2.5 text-xs font-semibold tracking-wide text-zinc-400 uppercase",
                    column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : "text-left",
                  )}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-t border-white/[0.07] transition hover:bg-white/[0.02]">
                {block.columns.map((column) => {
                  const cell = row[column.key];
                  return (
                    <td
                      key={column.key}
                      className={cx(
                        "px-4 py-2.5 text-zinc-300",
                        column.align === "right" ? "text-right font-mono" : column.align === "center" ? "text-center" : "text-left",
                      )}
                    >
                      {cell === null || cell === undefined ? (
                        <span className="text-zinc-600">—</span>
                      ) : typeof cell === "boolean" ? (
                        cell ? (
                          <Check className="inline h-4 w-4 text-emerald-300" />
                        ) : (
                          <XCircle className="inline h-4 w-4 text-zinc-600" />
                        )
                      ) : (
                        String(cell)
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {block.caption ? <figcaption className="border-t border-white/[0.07] px-4 py-2 text-xs text-zinc-500">{block.caption}</figcaption> : null}
    </figure>
  );
}

export function ImageBlock({ block }: { block: BlockOf<"image"> }) {
  return (
    <figure className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.02]">
      <img src={block.src} alt={block.alt ?? ""} className="h-auto w-full" loading="lazy" />
      {block.caption ? <figcaption className="px-4 py-2.5 text-xs text-zinc-500">{block.caption}</figcaption> : null}
    </figure>
  );
}

const STEP_ICONS = {
  pending: CircleDot,
  active: CircleDot,
  done: Check,
  error: XCircle,
} as const;

export function StepsBlock({ block }: { block: BlockOf<"steps"> }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
      {block.title ? <div className="mb-3 text-sm font-medium text-zinc-300">{block.title}</div> : null}
      <ol className="space-y-2.5">
        {block.items.map((item, i) => {
          const status = item.status ?? "pending";
          const Icon = STEP_ICONS[status];
          return (
            <li key={`${item.label}-${i}`} className="flex items-start gap-3 text-sm">
              <Icon
                className={cx(
                  "mt-0.5 h-4 w-4 shrink-0",
                  status === "done" && "text-emerald-300",
                  status === "active" && "animate-soft-pulse text-indigo-300",
                  status === "error" && "text-rose-300",
                  status === "pending" && "text-zinc-600",
                )}
              />
              <span className={cx("min-w-0 flex-1", status === "pending" ? "text-zinc-500" : "text-zinc-200")}>
                {item.label}
                {item.detail ? <span className="mt-0.5 block text-xs text-zinc-500">{item.detail}</span> : null}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function ProgressBlock({ block }: { block: BlockOf<"progress"> }) {
  const percent = Math.round(block.value * 100);
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
      <div className="mb-2.5 flex items-baseline justify-between gap-3">
        <span className="text-sm text-zinc-300">{block.label ?? "Progress"}</span>
        <span className="font-mono text-xs text-zinc-400">{percent}%</span>
      </div>
      <div className="relative h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-indigo-400 to-violet-400 transition-[width] duration-500"
          style={{ width: `${Math.max(2, percent)}%` }}
        />
      </div>
      {block.detail ? <div className="mt-2 text-xs text-zinc-500">{block.detail}</div> : null}
    </div>
  );
}

export function DividerBlock() {
  return <div className="h-px w-full bg-gradient-to-r from-transparent via-white/10 to-transparent" />;
}
