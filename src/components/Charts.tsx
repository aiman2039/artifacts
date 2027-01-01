import type { BlockOf } from "../../shared/blocks";
import { compactNumber, truncate } from "../lib/format";

type Point = { label: string; value: number };

const PALETTE = ["#818cf8", "#34d399", "#fbbf24", "#fb7185", "#38bdf8", "#c084fc", "#fb923c", "#2dd4bf"];
const W = 640;
const H = 260;

function formatValue(value: number, unit?: string): string {
  return `${compactNumber(value)}${unit ?? ""}`;
}

export function ChartBlockView({ block }: { block: BlockOf<"chart"> }) {
  return (
    <figure className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.02] p-4 sm:p-5">
      {block.title ? <figcaption className="mb-3 text-sm font-medium text-zinc-300">{block.title}</figcaption> : null}
      {block.kind === "bar" ? <BarChart data={block.data} unit={block.unit} /> : null}
      {block.kind === "line" || block.kind === "area" ? (
        <LineChart data={block.data} unit={block.unit} area={block.kind === "area"} />
      ) : null}
      {block.kind === "pie" ? <DonutChart data={block.data} unit={block.unit} /> : null}
      {block.caption ? <figcaption className="mt-3 text-xs text-zinc-500">{block.caption}</figcaption> : null}
    </figure>
  );
}

function BarChart({ data, unit }: { data: Point[]; unit?: string }) {
  const values = data.map((d) => d.value);
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const padT = 22;
  const padB = 34;
  const padX = 6;
  const innerW = W - padX * 2;
  const innerH = H - padT - padB;
  const slot = innerW / data.length;
  const barW = Math.max(4, Math.min(52, slot * 0.6));
  const y = (value: number) => padT + innerH * (1 - (value - min) / span);
  const baseline = y(0);
  const labelEvery = Math.ceil(data.length / 16);
  const showValues = data.length <= 10;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="bar chart">
      {[0.25, 0.5, 0.75].map((t) => (
        <line
          key={t}
          x1={padX}
          x2={W - padX}
          y1={padT + innerH * t}
          y2={padT + innerH * t}
          stroke="rgba(255,255,255,0.06)"
          strokeWidth={1}
        />
      ))}
      {data.map((d, i) => {
        const x = padX + slot * i + (slot - barW) / 2;
        const top = Math.min(y(d.value), baseline);
        const height = Math.max(1.5, Math.abs(y(d.value) - baseline));
        const color = data.length === 1 ? PALETTE[0] : PALETTE[0];
        return (
          <g key={`${d.label}-${i}`}>
            <title>{`${d.label}: ${formatValue(d.value, unit)}`}</title>
            <rect x={x} y={top} width={barW} height={height} rx={Math.min(7, barW / 2)} fill={color} opacity={0.92} />
            {showValues ? (
              <text x={x + barW / 2} y={top - 6} textAnchor="middle" fontSize={11} fill="#a1a1aa">
                {formatValue(d.value, unit)}
              </text>
            ) : null}
            {i % labelEvery === 0 ? (
              <text x={x + barW / 2} y={H - 12} textAnchor="middle" fontSize={11} fill="#71717a">
                {truncate(d.label, 10)}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

function LineChart({ data, unit, area }: { data: Point[]; unit?: string; area: boolean }) {
  const values = data.map((d) => d.value);
  const max = Math.max(...values);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const padT = 22;
  const padB = 34;
  const padX = 14;
  const innerW = W - padX * 2;
  const innerH = H - padT - padB;
  const stepX = data.length > 1 ? innerW / (data.length - 1) : 0;
  const x = (i: number) => (data.length > 1 ? padX + i * stepX : W / 2);
  const y = (value: number) => padT + innerH * (1 - (value - min) / span);

  const line = data.map((d, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(" ");
  const areaPath = `${line} L${x(data.length - 1).toFixed(1)},${(padT + innerH).toFixed(1)} L${x(0).toFixed(1)},${(padT + innerH).toFixed(1)} Z`;
  const labelEvery = Math.max(1, Math.ceil(data.length / 12));
  const showDots = data.length <= 24;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="line chart">
      <defs>
        <linearGradient id="area-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={PALETTE[0]} stopOpacity={0.35} />
          <stop offset="100%" stopColor={PALETTE[0]} stopOpacity={0.02} />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((t) => (
        <line
          key={t}
          x1={padX}
          x2={W - padX}
          y1={padT + innerH * t}
          y2={padT + innerH * t}
          stroke="rgba(255,255,255,0.06)"
          strokeWidth={1}
        />
      ))}
      {area ? <path d={areaPath} fill="url(#area-fill)" /> : null}
      <path d={line} fill="none" stroke={PALETTE[0]} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
      {data.map((d, i) =>
        showDots ? (
          <circle key={`${d.label}-${i}`} cx={x(i)} cy={y(d.value)} r={3.5} fill="#09090b" stroke={PALETTE[0]} strokeWidth={2}>
            <title>{`${d.label}: ${formatValue(d.value, unit)}`}</title>
          </circle>
        ) : (
          <g key={`${d.label}-${i}`}>
            <title>{`${d.label}: ${formatValue(d.value, unit)}`}</title>
            <circle cx={x(i)} cy={y(d.value)} r={7} fill="transparent" />
          </g>
        ),
      )}
      {data.map((d, i) =>
        i % labelEvery === 0 ? (
          <text key={`label-${i}`} x={x(i)} y={H - 12} textAnchor="middle" fontSize={11} fill="#71717a">
            {truncate(d.label, 10)}
          </text>
        ) : null,
      )}
    </svg>
  );
}

function DonutChart({ data, unit }: { data: Point[]; unit?: string }) {
  const total = data.reduce((sum, d) => sum + Math.max(0, d.value), 0) || 1;
  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:gap-8">
      <svg viewBox="0 0 200 200" className="h-44 w-44 shrink-0" role="img" aria-label="donut chart">
        <circle cx={100} cy={100} r={radius} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={26} />
        {data.map((d, i) => {
          const fraction = Math.max(0, d.value) / total;
          const dash = fraction * circumference;
          const element = (
            <circle
              key={`${d.label}-${i}`}
              cx={100}
              cy={100}
              r={radius}
              fill="none"
              stroke={PALETTE[i % PALETTE.length]}
              strokeWidth={26}
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 100 100)"
            >
              <title>{`${d.label}: ${formatValue(d.value, unit)} (${Math.round(fraction * 100)}%)`}</title>
            </circle>
          );
          offset += dash;
          return element;
        })}
        <text x={100} y={96} textAnchor="middle" fontSize={22} fill="#fafafa" fontWeight={600}>
          {formatValue(total, unit)}
        </text>
        <text x={100} y={116} textAnchor="middle" fontSize={11} fill="#71717a">
          total
        </text>
      </svg>
      <ul className="grid w-full grid-cols-1 gap-1.5 text-sm sm:grid-cols-2">
        {data.map((d, i) => (
          <li key={`${d.label}-${i}`} className="flex items-center justify-between gap-3 rounded-lg px-1.5 py-1">
            <span className="flex min-w-0 items-center gap-2 text-zinc-300">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
              <span className="truncate">{d.label}</span>
            </span>
            <span className="shrink-0 font-mono text-xs text-zinc-400">
              {formatValue(d.value, unit)} · {Math.round((Math.max(0, d.value) / total) * 100)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
