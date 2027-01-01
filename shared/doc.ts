import type { Block } from "./blocks";
import type { CanvasStatus, Op } from "./ops";

/**
 * The document is small on purpose: an ordered list of blocks, a title and a
 * status pill. Everything else (events, sockets, credentials) lives in the room.
 */
export type CanvasDoc = {
  id: string;
  title: string;
  blocks: Block[];
  status: CanvasStatus | null;
  version: number;
  createdAt: number;
  updatedAt: number;
};

export function emptyDoc(id: string, title = "Untitled canvas", now = Date.now()): CanvasDoc {
  return { id, title, blocks: [], status: null, version: 0, createdAt: now, updatedAt: now };
}

/**
 * Apply ops in order. Pure and deterministic — the Durable Object and every
 * browser run this same function, so the agent's writes and what people see
 * cannot drift apart.
 */
export function applyOps(doc: CanvasDoc, ops: Op[]): CanvasDoc {
  let next: CanvasDoc = doc;
  for (const op of ops) next = applyOp(next, op);
  return next === doc ? doc : { ...next, version: doc.version + 1 };
}

export function applyOp(doc: CanvasDoc, op: Op): CanvasDoc {
  switch (op.op) {
    case "set_title":
      return { ...doc, title: op.title };
    case "set_status":
      return { ...doc, status: op.status };
    case "set_blocks":
      return { ...doc, blocks: dedupeById(op.blocks) };
    case "clear":
      return { ...doc, blocks: [] };
    case "remove_block":
      return doc.blocks.some((b) => b.id === op.id) ? { ...doc, blocks: doc.blocks.filter((b) => b.id !== op.id) } : doc;
    case "upsert_block": {
      const existing = doc.blocks.findIndex((b) => b.id === op.block.id);
      if (existing !== -1) {
        const blocks = doc.blocks.slice();
        blocks[existing] = op.block;
        return { ...doc, blocks };
      }
      const at = op.index === undefined ? doc.blocks.length : clamp(op.index, 0, doc.blocks.length);
      const blocks = doc.blocks.slice();
      blocks.splice(at, 0, op.block);
      return { ...doc, blocks };
    }
  }
}

function dedupeById(blocks: Block[]): Block[] {
  const seen = new Set<string>();
  const out: Block[] = [];
  for (let i = blocks.length - 1; i >= 0; i--) {
    const block = blocks[i];
    if (!block || seen.has(block.id)) continue;
    seen.add(block.id);
    out.push(block);
  }
  return out.reverse();
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}
