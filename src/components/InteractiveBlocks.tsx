import { Check, Send } from "lucide-react";
import { useState } from "react";
import type { BlockOf } from "../../shared/blocks";
import { cx } from "../lib/format";
import { fingerprintOf } from "../lib/useCanvasSession";
import type { Answer } from "../lib/useCanvasSession";

export type EmitFn = (name: string, blockId: string, data: unknown, fingerprint: string) => void;

function SentNote({ children }: { children?: string }) {
  return (
    <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-200">
      <Check className="h-3.5 w-3.5" />
      {children ?? "Sent to your agent"}
    </div>
  );
}

function answeredChoice(answer: Answer | undefined): string[] {
  if (!answer || typeof answer.data !== "object" || answer.data === null) return [];
  const data = answer.data as { choice?: unknown; choices?: unknown };
  if (typeof data.choice === "string") return [data.choice];
  if (Array.isArray(data.choices)) return data.choices.filter((v): v is string => typeof v === "string");
  return [];
}

export function OptionsBlock({
  block,
  answer,
  emit,
}: {
  block: BlockOf<"options">;
  answer?: Answer;
  emit: EmitFn;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const emitName = block.emit ?? "answer";
  const answered = Boolean(answer);
  const chosen = answeredChoice(answer);
  const multi = Boolean(block.multi);

  const send = (ids: string[]) => {
    const data = ids.length === 1 && !multi ? { choice: ids[0] } : { choices: ids };
    emit(emitName, block.id, data, fingerprintOf(block));
  };

  return (
    <div className="rounded-2xl border border-indigo-400/20 bg-gradient-to-b from-indigo-500/[0.08] to-white/[0.02] p-4 sm:p-5">
      <div className="text-[15px] font-medium text-zinc-100">{block.prompt}</div>
      {block.description ? <div className="mt-1 text-sm text-zinc-400">{block.description}</div> : null}

      <div className={cx("mt-4 grid gap-2", block.choices.length > 4 ? "sm:grid-cols-2" : "grid-cols-1")}>
        {block.choices.map((choice) => {
          const isChosen = chosen.includes(choice.id);
          const isSelected = selected.includes(choice.id);
          const active = answered ? isChosen : isSelected;
          return (
            <button
              key={choice.id}
              type="button"
              disabled={answered}
              onClick={() => {
                if (multi) {
                  setSelected((prev) => (prev.includes(choice.id) ? prev.filter((id) => id !== choice.id) : [...prev, choice.id]));
                } else {
                  send([choice.id]);
                }
              }}
              className={cx(
                "group flex items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition",
                active
                  ? "border-indigo-400/60 bg-indigo-500/15"
                  : "border-white/10 bg-white/[0.03] hover:border-indigo-400/40 hover:bg-white/[0.06]",
                answered && !isChosen && "opacity-40",
                !answered && "cursor-pointer",
              )}
            >
              <span
                className={cx(
                  "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                  active ? "border-indigo-300 bg-indigo-400" : "border-white/25",
                )}
              >
                {active ? <Check className="h-3 w-3 text-zinc-950" /> : null}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-zinc-100">{choice.label}</span>
                {choice.description ? <span className="mt-0.5 block text-xs text-zinc-400">{choice.description}</span> : null}
              </span>
            </button>
          );
        })}
      </div>

      {multi && !answered ? (
        <button
          type="button"
          disabled={selected.length === 0}
          onClick={() => send(selected)}
          className="mt-3 inline-flex items-center gap-2 rounded-lg bg-indigo-500 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          {block.submitLabel ?? "Send"}
        </button>
      ) : null}

      {answered ? <SentNote /> : null}
    </div>
  );
}

type FieldValue = string | number | boolean;

export function FormBlock({
  block,
  answer,
  emit,
}: {
  block: BlockOf<"form">;
  answer?: Answer;
  emit: EmitFn;
}) {
  const emitName = block.emit ?? "submit";
  const [values, setValues] = useState<Record<string, FieldValue>>(() => {
    const initial: Record<string, FieldValue> = {};
    for (const field of block.fields) {
      if (field.default !== undefined) initial[field.name] = field.default;
      else if (field.type === "toggle") initial[field.name] = false;
      else if (field.type === "slider") initial[field.name] = field.min ?? 0;
      else initial[field.name] = "";
    }
    return initial;
  });
  const answered = Boolean(answer);

  const set = (name: string, value: FieldValue) => setValues((prev) => ({ ...prev, [name]: value }));

  return (
    <form
      className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 sm:p-5"
      onSubmit={(event) => {
        event.preventDefault();
        if (answered) return;
        emit(emitName, block.id, { values }, fingerprintOf(block));
      }}
    >
      {block.title ? <div className="text-[15px] font-medium text-zinc-100">{block.title}</div> : null}
      {block.description ? <div className="mt-1 text-sm text-zinc-400">{block.description}</div> : null}

      <div className="mt-4 space-y-4">
        {block.fields.map((field) => {
          const id = `${block.id}-${field.name}`;
          const value = values[field.name];
          return (
            <div key={field.name} className="space-y-1.5">
              {field.type !== "toggle" ? (
                <label htmlFor={id} className="block text-xs font-medium tracking-wide text-zinc-400 uppercase">
                  {field.label}
                </label>
              ) : null}

              {field.type === "textarea" ? (
                <textarea
                  id={id}
                  required={field.required}
                  placeholder={field.placeholder}
                  value={String(value ?? "")}
                  onChange={(e) => set(field.name, e.target.value)}
                  rows={4}
                  className="w-full resize-y rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-400/60 focus:outline-none"
                />
              ) : field.type === "select" ? (
                <select
                  id={id}
                  required={field.required}
                  value={String(value ?? "")}
                  onChange={(e) => set(field.name, e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-zinc-100 focus:border-indigo-400/60 focus:outline-none"
                >
                  <option value="">{field.placeholder ?? "Choose…"}</option>
                  {(field.options ?? []).map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              ) : field.type === "toggle" ? (
                <label htmlFor={id} className="flex cursor-pointer items-center gap-3 text-sm text-zinc-200">
                  <span
                    className={cx(
                      "relative h-5 w-9 shrink-0 rounded-full border transition",
                      value ? "border-indigo-400/60 bg-indigo-500/70" : "border-white/15 bg-white/[0.06]",
                    )}
                  >
                    <span
                      className={cx(
                        "absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white transition-all",
                        value ? "left-4.5" : "left-0.5",
                      )}
                    />
                  </span>
                  {field.label}
                  <input
                    id={id}
                    type="checkbox"
                    className="sr-only"
                    checked={Boolean(value)}
                    onChange={(e) => set(field.name, e.target.checked)}
                  />
                </label>
              ) : field.type === "slider" ? (
                <div className="flex items-center gap-3">
                  <input
                    id={id}
                    type="range"
                    min={field.min ?? 0}
                    max={field.max ?? 100}
                    step={field.step ?? 1}
                    value={Number(value ?? field.min ?? 0)}
                    onChange={(e) => set(field.name, Number(e.target.value))}
                    className="h-1.5 w-full cursor-pointer accent-indigo-400"
                  />
                  <span className="w-12 shrink-0 text-right font-mono text-sm text-zinc-300">{String(value)}</span>
                </div>
              ) : (
                <input
                  id={id}
                  type={field.type === "email" ? "email" : field.type === "number" ? "number" : "text"}
                  required={field.required}
                  placeholder={field.placeholder}
                  value={String(value ?? "")}
                  onChange={(e) => set(field.name, field.type === "number" ? Number(e.target.value) : e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-indigo-400/60 focus:outline-none"
                />
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-5 flex items-center gap-3">
        <button
          type="submit"
          disabled={answered}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-500 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-indigo-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          {block.submitLabel ?? "Send"}
        </button>
        {answered ? <SentNote>{block.doneText ?? "Sent to your agent"}</SentNote> : null}
      </div>
    </form>
  );
}

export function ActionsBlock({
  block,
  answer,
  emit,
}: {
  block: BlockOf<"actions">;
  answer?: Answer;
  emit: EmitFn;
}) {
  const emitName = block.emit ?? "action";
  const pressed = answer && typeof answer.data === "object" && answer.data !== null ? (answer.data as { action?: unknown }).action : undefined;

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
      {block.prompt ? <div className="mb-3 text-sm text-zinc-300">{block.prompt}</div> : null}
      <div className="flex flex-wrap items-center gap-2">
        {block.buttons.map((button) => {
          const isPressed = pressed === button.id;
          return (
            <button
              key={button.id}
              type="button"
              disabled={Boolean(answer)}
              onClick={() => emit(emitName, block.id, { action: button.id }, fingerprintOf(block))}
              className={cx(
                "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition disabled:cursor-not-allowed",
                button.style === "primary"
                  ? "bg-indigo-500 text-white hover:bg-indigo-400"
                  : button.style === "danger"
                    ? "bg-rose-500/90 text-white hover:bg-rose-500"
                    : "border border-white/10 bg-white/[0.06] text-zinc-100 hover:bg-white/[0.1]",
                answer && !isPressed && "opacity-40",
                isPressed && "ring-2 ring-white/30",
              )}
            >
              {isPressed ? <Check className="h-3.5 w-3.5" /> : null}
              {button.label}
            </button>
          );
        })}
      </div>
      {answer ? <SentNote /> : null}
    </div>
  );
}
