import { z } from "zod";

/**
 * The canvas vocabulary.
 *
 * An agent writes blocks onto a canvas; the browser renders them. Every block
 * has a stable `id` so the agent can patch it later without rewriting the page
 * (that is what makes the canvas feel live instead of a sequence of reloads).
 *
 * Interactive blocks (`options`, `form`, `actions`, `graph`, `html`) carry an
 * `emit` name: when the person on the canvas clicks, the canvas sends an event
 * back to the agent under that name. That is the "communicate" half.
 */

export const blockIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_.:-]+$/, "Block id may only contain letters, numbers, _ . : -");

const emitNameSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_.:-]+$/, "Event name may only contain letters, numbers, _ . : -");

export const headingBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal("heading"),
  text: z.string().min(1).max(300),
  eyebrow: z.string().max(80).optional(),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
});

export const textBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal("text"),
  markdown: z.string().max(40_000),
});

export const calloutBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal("callout"),
  markdown: z.string().max(20_000),
  tone: z.enum(["info", "success", "warn", "danger"]).optional(),
  title: z.string().max(160).optional(),
});

export const codeBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal("code"),
  code: z.string().max(120_000),
  language: z.string().max(32).optional(),
  filename: z.string().max(160).optional(),
  caption: z.string().max(300).optional(),
});

export const statsBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal("stats"),
  items: z
    .array(
      z.object({
        label: z.string().min(1).max(80),
        value: z.string().min(1).max(80),
        hint: z.string().max(120).optional(),
        delta: z.string().max(40).optional(),
        trend: z.enum(["up", "down", "flat"]).optional(),
      }),
    )
    .min(1)
    .max(6),
});

export const tableBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal("table"),
  columns: z
    .array(
      z.object({
        key: z.string().min(1).max(64),
        label: z.string().min(1).max(120),
        align: z.enum(["left", "right", "center"]).optional(),
      }),
    )
    .min(1)
    .max(20),
  rows: z
    .array(z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])))
    .max(500),
  caption: z.string().max(300).optional(),
});

export const chartBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal("chart"),
  kind: z.enum(["bar", "line", "area", "pie"]),
  title: z.string().max(160).optional(),
  unit: z.string().max(16).optional(),
  data: z.array(z.object({ label: z.string().max(80), value: z.number().finite() })).min(1).max(200),
  caption: z.string().max(300).optional(),
});

export const imageBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal("image"),
  src: z
    .string()
    .max(1_500_000)
    .refine((s) => /^(https:\/\/|data:image\/)/i.test(s), "Image src must be an https URL or a data:image URI"),
  alt: z.string().max(300).optional(),
  caption: z.string().max(300).optional(),
});

export const graphNodeSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(160),
  description: z.string().max(400).optional(),
  kind: z.enum(["default", "input", "output", "decision", "note"]).optional(),
  status: z.enum(["idle", "active", "done", "error"]).optional(),
  /** Buttons rendered inside the node. Clicking one emits an event. */
  choices: z
    .array(z.object({ id: z.string().min(1).max(64), label: z.string().min(1).max(80) }))
    .max(6)
    .optional(),
  emit: emitNameSchema.optional(),
});

export const graphBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal("graph"),
  title: z.string().max(160).optional(),
  caption: z.string().max(300).optional(),
  layout: z.enum(["lr", "tb"]).optional(),
  height: z.number().int().min(240).max(2000).optional(),
  emit: emitNameSchema.optional(),
  nodes: z.array(graphNodeSchema).min(1).max(120),
  edges: z
    .array(
      z.object({
        from: z.string().min(1).max(64),
        to: z.string().min(1).max(64),
        label: z.string().max(80).optional(),
        style: z.enum(["solid", "dashed"]).optional(),
      }),
    )
    .max(300),
});

export const htmlBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal("html"),
  html: z.string().max(400_000),
  title: z.string().max(160).optional(),
  height: z.number().int().min(80).max(4000).optional(),
  autoHeight: z.boolean().optional(),
});

export const optionsBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal("options"),
  prompt: z.string().min(1).max(400),
  description: z.string().max(600).optional(),
  choices: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        label: z.string().min(1).max(120),
        description: z.string().max(300).optional(),
      }),
    )
    .min(2)
    .max(8),
  multi: z.boolean().optional(),
  emit: emitNameSchema.optional(),
  submitLabel: z.string().max(40).optional(),
});

export const formFieldSchema = z.object({
  name: z.string().min(1).max(64),
  label: z.string().min(1).max(120),
  type: z.enum(["text", "textarea", "number", "email", "select", "toggle", "slider"]),
  placeholder: z.string().max(120).optional(),
  required: z.boolean().optional(),
  options: z.array(z.object({ label: z.string().max(80), value: z.string().max(80) })).max(30).optional(),
  default: z.union([z.string().max(2000), z.number(), z.boolean()]).optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().optional(),
});

export const formBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal("form"),
  title: z.string().max(160).optional(),
  description: z.string().max(600).optional(),
  fields: z.array(formFieldSchema).min(1).max(20),
  submitLabel: z.string().max(40).optional(),
  emit: emitNameSchema.optional(),
  doneText: z.string().max(160).optional(),
});

export const actionsBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal("actions"),
  prompt: z.string().max(300).optional(),
  emit: emitNameSchema.optional(),
  buttons: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        label: z.string().min(1).max(60),
        style: z.enum(["primary", "default", "danger"]).optional(),
      }),
    )
    .min(1)
    .max(6),
});

export const stepsBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal("steps"),
  title: z.string().max(160).optional(),
  items: z
    .array(
      z.object({
        label: z.string().min(1).max(160),
        status: z.enum(["pending", "active", "done", "error"]).optional(),
        detail: z.string().max(300).optional(),
      }),
    )
    .min(1)
    .max(40),
});

export const progressBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal("progress"),
  label: z.string().max(160).optional(),
  detail: z.string().max(200).optional(),
  value: z.number().min(0).max(1),
});

export const dividerBlockSchema = z.object({
  id: blockIdSchema,
  type: z.literal("divider"),
});

export const blockSchema = z.discriminatedUnion("type", [
  headingBlockSchema,
  textBlockSchema,
  calloutBlockSchema,
  codeBlockSchema,
  statsBlockSchema,
  tableBlockSchema,
  chartBlockSchema,
  imageBlockSchema,
  graphBlockSchema,
  htmlBlockSchema,
  optionsBlockSchema,
  formBlockSchema,
  actionsBlockSchema,
  stepsBlockSchema,
  progressBlockSchema,
  dividerBlockSchema,
]);

export type Block = z.infer<typeof blockSchema>;
export type BlockType = Block["type"];
export type BlockOf<T extends BlockType> = Extract<Block, { type: T }>;

export const blocksSchema = z.array(blockSchema).max(200);

/** Block types that can send an event back to the agent. */
export const INTERACTIVE_TYPES = ["options", "form", "actions", "graph", "html"] as const;

export function isInteractive(type: BlockType): boolean {
  return (INTERACTIVE_TYPES as readonly string[]).includes(type);
}

export function blockSummary(block: Block): string {
  switch (block.type) {
    case "heading":
      return `heading: ${block.text}`;
    case "text":
      return `text: ${block.markdown.replace(/\s+/g, " ").slice(0, 60)}`;
    case "callout":
      return `callout: ${block.markdown.replace(/\s+/g, " ").slice(0, 60)}`;
    case "code":
      return `code${block.language ? ` (${block.language})` : ""}: ${block.code.split("\n")[0]?.slice(0, 50) ?? ""}`;
    case "stats":
      return `stats: ${block.items.map((i) => `${i.label}=${i.value}`).join(", ").slice(0, 80)}`;
    case "table":
      return `table: ${block.rows.length} rows, columns ${block.columns.map((c) => c.key).join("/")}`;
    case "chart":
      return `${block.kind} chart: ${block.data.length} points`;
    case "image":
      return `image${block.alt ? `: ${block.alt}` : ""}`;
    case "graph":
      return `graph: ${block.nodes.length} nodes, ${block.edges.length} edges`;
    case "html":
      return `html: ${block.html.length} bytes`;
    case "options":
      return `options: ${block.prompt.slice(0, 50)}`;
    case "form":
      return `form: ${block.fields.map((f) => f.name).join(", ")}`;
    case "actions":
      return `actions: ${block.buttons.map((b) => b.label).join(", ")}`;
    case "steps":
      return `steps: ${block.items.map((i) => i.status ?? "pending").join(", ")}`;
    case "progress":
      return `progress: ${Math.round(block.value * 100)}%`;
    case "divider":
      return "divider";
  }
}
