import { z } from "zod";
import { blockIdSchema, blocksSchema, blockSchema } from "./blocks";

/**
 * Mutations. The agent never writes the whole document by hand unless it wants
 * to: it sends ops, the Durable Object applies them in order and broadcasts the
 * same ops to every connected browser, which applies them with the same reducer.
 */

export const canvasStatusSchema = z.object({
  state: z.enum(["idle", "working", "error"]),
  message: z.string().max(200).optional(),
});

export type CanvasStatus = z.infer<typeof canvasStatusSchema>;

export const opSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("set_title"), title: z.string().min(1).max(200) }),
  z.object({ op: z.literal("set_status"), status: canvasStatusSchema }),
  /** Replace every block on the canvas. */
  z.object({ op: z.literal("set_blocks"), blocks: blocksSchema }),
  /** Replace the block with this id, or insert it (at `index`, else at the end). */
  z.object({ op: z.literal("upsert_block"), block: blockSchema, index: z.number().int().min(0).optional() }),
  z.object({ op: z.literal("remove_block"), id: blockIdSchema }),
  z.object({ op: z.literal("clear") }),
]);

export type Op = z.infer<typeof opSchema>;

export const opsSchema = z.array(opSchema).min(1).max(200);
export type Ops = z.infer<typeof opsSchema>;

/** Hard ceilings so one free canvas cannot be used as free blob storage. */
export const MAX_DOC_BYTES = 1_000_000;
export const MAX_BLOCKS = 200;

export class DocTooLargeError extends Error {}
export function assertDocSize(blocks: unknown): void {
  const bytes = new TextEncoder().encode(JSON.stringify(blocks)).length;
  if (bytes > MAX_DOC_BYTES) {
    throw new DocTooLargeError(
      `Canvas content is ${(bytes / 1024).toFixed(0)} KB, the limit is ${MAX_DOC_BYTES / 1000} KB. Remove blocks (canvas_remove / canvas_clear) or split the page, then write again.`,
    );
  }
}
