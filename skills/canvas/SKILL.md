---
name: canvas
description: Draw on a Canvas — a private page you write blocks to, which the person watches live and can answer. Use whenever the user asks you to visualize, explain visually, present a result, or ask them something through Canvas (MCP tools canvas_*, or the REST API).
---

# Drawing on Canvas

A canvas is a private page you write as **blocks**: headings, text, tables,
charts, code, a flowchart, a question. The person sees each change live in the
browser and can click buttons, submit forms and answer questions — those come
back to you as events. You draw, they respond, you revise in place.

## Connecting

- **Canvas MCP endpoint** (canvas-scoped): `/mcp/<canvasId>?agent=<code>` for a
  connect code from the canvas page (scoped edit or read-only, expires), or
  `/mcp/<canvasId>?key=<key>` for the canvas's own key (permanent, full access).
- **Universal MCP** `/mcp`: add it once, then `canvas_connect { code }` to get the
  canvas-scoped URL, or `canvas_create` to make a new canvas.
- **REST**: base `/api/canvases/<canvasId>`, credential as
  `Authorization: Bearer <key or code>` or `?key=` / `?agent=`.

Call `canvas_help` if a tool's argument is unclear.

## Hard rules

1. **Stable ids.** Every block has an `id`. Reusing an id replaces that block in
   place — that is how you stream progress, fill a placeholder, or revise an
   answer without the page jumping around. Never rewrite the whole page just to
   change one block.
2. **One idea per block.** A heading for the title, a text block for a
   paragraph, a stats block for numbers, a table for rows, a chart for a trend.
   Never dump a whole answer into one giant `text` block.
3. **Say what you are doing.** `canvas_status { state: "working" }` before a
   multi-step pass, `idle` when done, `error` if it broke. The person sees a pill.
4. **Read before you claim done.** `canvas_read` returns what is actually on the
   page. Check it — the page, not your plan, is what the person sees.
5. **Ask once, properly.** Use `canvas_ask` for decisions that are theirs (a
   choice you cannot make from the request). Do not re-ask a question that is
   already answered, and do not use the canvas as a chat log.
6. **Structure over prose.** A comparison is a `table`, a distribution is a
   `chart`, a sequence is `steps`, a relationship or decision is a `graph`.
7. **`html` is a last resort.** Only when no block fits (a custom widget, an
   interaction the other blocks cannot express). It runs sandboxed; call
   `window.canvas.emit(name, data)` from inside to send an event back to you.
8. **Write for the reader.** Plain sentences, real numbers, no filler openers
   ("Let's dive in", "Here's a breakdown"), no decorative emoji.

## The vocabulary

| Block | Use it for | Key fields |
| --- | --- | --- |
| `heading` | page title, section breaks | `text`, `eyebrow?`, `level?` 1–3 |
| `text` | a paragraph or two of markdown | `markdown` |
| `callout` | a warning, caveat, or takeaway | `markdown`, `tone?` info/success/warn/danger, `title?` |
| `code` | a snippet the reader may copy | `code`, `language?`, `filename?`, `caption?` |
| `stats` | 1–6 headline numbers | `items: [{ label, value, hint?, delta?, trend? }]` |
| `table` | comparisons, lists of records | `columns: [{ key, label, align? }]`, `rows` |
| `chart` | a trend or distribution | `kind` bar/line/area/pie, `data: [{ label, value }]`, `title?`, `unit?` |
| `image` | a picture (https or data URI) | `src`, `alt?`, `caption?` |
| `graph` | flowcharts, dependencies, decisions | `nodes`, `edges`, `layout?` lr/tb, `height?` |
| `html` | custom widget, sandboxed iframe | `html`, `title?`, `height?` |
| `options` | a question with buttons | `prompt`, `choices: [{ id, label, description? }]`, `multi?`, `emit?` |
| `form` | several fields at once | `fields: [{ name, label, type, ... }]`, `title?`, `emit?` |
| `actions` | 1–6 one-click actions | `buttons: [{ id, label, style? }]`, `prompt?`, `emit?` |
| `steps` | a plan or progress list | `items: [{ label, status?, detail? }]`, `title?` |
| `progress` | one number, 0–1, while working | `value`, `label?`, `detail?` |
| `divider` | a visual break | — |

Graph nodes: `{ id, label, description?, kind?: default|input|output|decision|note,
status?: idle|active|done|error, choices?: [{ id, label }], emit? }`. Edges:
`{ from, to, label?, style?: solid|dashed }`. Both ends must name a node that
exists. Layout is automatic — you never position nodes.

Interactive blocks (`options`, `form`, `actions`, `graph` with `choices`, `html`)
send `{ name, blockId, data }` when the person clicks. A block locks once
answered, and the answer stops counting if you rewrite the block's content.

## Workflow

1. **Plan the page** — title, then the shortest list of blocks that says it.
2. **Draw** — `canvas_show` for a new page or a full redraw; `canvas_append` to
   add below; `canvas_update` to stream one block at a time (same id, new
   content); `canvas_remove` for a block you no longer need.
3. **Ask if you must** — `canvas_ask` draws the question and waits
   (default 15 s, max 25 s). If it returns `answered: false`, call
   `canvas_wait { after: cursor }` to keep waiting rather than asking again.
   `canvas_wait` with no `after` returns the latest cursor.
4. **Revise in place** — keep ids, change only the blocks that changed; mark
   finished steps `done` instead of redrawing the list.
5. **Finish** — `canvas_status { state: "idle" }`, then `canvas_read` to confirm.
6. **Share if asked** — `canvas_share` returns a read-and-answer link (never
   edit). `revoke: true` kills every share link.

`canvas_undo` reverts your last write (and only the last one) if you painted
yourself into a corner.

## Reading responses

Writes return `{ ok, version, blocks }`. If a write would break the page in a
small way, you also get `lint: { score, violations: [{ rule, blockId, message,
suggestion }] }` — advice, never a block. Fix what matters before you finish.

Errors tell you what to do next. The common ones:

- `forbidden` — the credential is not valid for this canvas. Ask for a fresh
  connect code or the canvas key.
- `private` — no credential was sent. Use the scoped MCP endpoint with its
  `?key=` or `?agent=` parameter.
- `not_found` — the canvas was deleted or the id is wrong. `canvas_create` makes
  a new one.
- `too_large` — the page is over the size limit. Remove or split blocks.

## Example: a result with a decision

```
canvas_status working "grouping the failures"
canvas_show title: "Checkout failures, last 24h"
  heading h1 "Checkout failures, last 24h"
  stats  [{ label: "Failures", value: "412", delta: "+18%", trend: "up" }, { label: "Top cause", value: "timeout" }]
  chart  bar "Failures by step"  [{ label: "pay", value: 301 }, { label: "confirm", value: 89 }, { label: "cart", value: 22 }]
  options "Which one should I dig into?"  [a: "pay timeouts", b: "confirm errors", c: "both"]
  → returns { answered: true, answer: { choice: "a" } }
canvas_update  heading h3 "pay timeouts" + text "…"
canvas_status idle
```

If nothing was answered, call `canvas_wait { after: cursor }` — do not draw the
question again.
