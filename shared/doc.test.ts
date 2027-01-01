import { describe, expect, it } from "vitest";
import { applyOp, applyOps, emptyDoc } from "./doc";
import type { CanvasDoc } from "./doc";
import type { Op } from "./ops";
import type { Block } from "./blocks";

const heading = (id: string, text = id): Block => ({ id, type: "heading", text });

describe("applyOp", () => {
  it("appends a block at the end by default", () => {
    const doc = applyOp(emptyDoc("c_1"), { op: "upsert_block", block: heading("a") });
    expect(doc.blocks.map((b) => b.id)).toEqual(["a"]);
  });

  it("inserts at index and clamps out-of-range indexes", () => {
    let doc = emptyDoc("c_1");
    doc = applyOps(doc, [
      { op: "upsert_block", block: heading("a") },
      { op: "upsert_block", block: heading("c") },
      { op: "upsert_block", block: heading("b"), index: 1 },
      { op: "upsert_block", block: heading("z"), index: 999 },
      { op: "upsert_block", block: heading("first"), index: -5 },
    ]);
    expect(doc.blocks.map((b) => b.id)).toEqual(["first", "a", "b", "c", "z"]);
  });

  it("replaces in place when the id already exists, ignoring index", () => {
    let doc = applyOps(emptyDoc("c_1"), [
      { op: "upsert_block", block: heading("a") },
      { op: "upsert_block", block: heading("b") },
    ]);
    doc = applyOp(doc, { op: "upsert_block", block: heading("a", "changed"), index: 1 });
    expect(doc.blocks.map((b) => b.id)).toEqual(["a", "b"]);
    expect(doc.blocks[0]).toMatchObject({ text: "changed" });
  });

  it("removes a block, and removing a missing one is a no-op", () => {
    const doc = applyOps(emptyDoc("c_1"), [
      { op: "upsert_block", block: heading("a") },
      { op: "upsert_block", block: heading("b") },
    ]);
    const removed = applyOp(doc, { op: "remove_block", id: "a" });
    expect(removed.blocks.map((b) => b.id)).toEqual(["b"]);
    expect(applyOp(removed, { op: "remove_block", id: "nope" })).toBe(removed);
  });

  it("keeps the last block when set_blocks repeats an id", () => {
    const doc = applyOp(emptyDoc("c_1"), {
      op: "set_blocks",
      blocks: [heading("a", "old"), heading("b"), heading("a", "new")],
    });
    expect(doc.blocks.map((b) => b.id)).toEqual(["b", "a"]);
    expect(doc.blocks[1]).toMatchObject({ text: "new" });
  });

  it("clears, renames and sets status", () => {
    let doc = applyOps(emptyDoc("c_1"), [{ op: "upsert_block", block: heading("a") }]);
    doc = applyOps(doc, [
      { op: "set_title", title: "Auth flow" },
      { op: "set_status", status: { state: "working", message: "thinking" } },
      { op: "clear" },
    ]);
    expect(doc.title).toBe("Auth flow");
    expect(doc.status?.state).toBe("working");
    expect(doc.blocks).toEqual([]);
  });

  it("does not mutate the input document", () => {
    const doc = emptyDoc("c_1");
    const snapshot = structuredClone(doc);
    applyOps(doc, [{ op: "upsert_block", block: heading("a") }, { op: "set_title", title: "x" }]);
    expect(doc).toEqual(snapshot);
  });
});

describe("applyOps", () => {
  const ops: Op[] = [
    { op: "upsert_block", block: heading("a") },
    { op: "set_title", title: "Two" },
  ];

  it("is deterministic: the room and the browser reach the same document", () => {
    const start = emptyDoc("c_1", "Start", 1);
    expect(applyOps(start, ops)).toEqual(applyOps(start, ops));
  });

  it("bumps the version once per batch, and not at all for a batch that changes nothing", () => {
    const start = emptyDoc("c_1", "Start", 1);
    const once = applyOps(start, ops);
    expect(once.version).toBe(1);

    const noop = applyOps(once, [{ op: "remove_block", id: "missing" }]);
    expect(noop).toBe(once);
    expect(noop.version).toBe(1);

    // A batch of three real changes is still one version.
    const batch = applyOps(once, [
      { op: "set_title", title: "Three" },
      { op: "set_status", status: { state: "idle" } },
      { op: "remove_block", id: "a" },
    ]);
    expect(batch.version).toBe(2);
  });

  it("converges: the room and a browser that saw the same ops in the same order agree", () => {
    const base = emptyDoc("c_1", "Base", 1);
    const batches: Op[][] = [
      [{ op: "upsert_block", block: heading("a") }],
      [{ op: "upsert_block", block: heading("b") }],
      [
        { op: "upsert_block", block: heading("a", "rewritten") },
        { op: "upsert_block", block: heading("c"), index: 1 },
      ],
      [{ op: "set_title", title: "Renamed" }, { op: "remove_block", id: "b" }],
    ];

    // The room applies batch by batch; a browser that connects later receives
    // the same batches over the socket (or one replayed document).
    const room = batches.reduce<CanvasDoc>((doc, batch) => applyOps(doc, batch), base);
    const browser = batches.reduce<CanvasDoc>((doc, batch) => applyOps(doc, batch), structuredClone(base));
    expect(browser).toEqual(room);
    // One batch or four, the content lands in the same place; only the version
    // counter differs, because it counts batches.
    const flat = applyOps(base, batches.flat());
    expect(flat.blocks).toEqual(room.blocks);
    expect(flat.version).toBe(1);
    expect(room.version).toBe(batches.length);
  });
});
