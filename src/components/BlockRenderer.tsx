import type { ReactNode } from "react";
import type { Block } from "../../shared/blocks";
import { fingerprintOf } from "../lib/useCanvasSession";
import type { Answer } from "../lib/useCanvasSession";
import {
  CalloutBlock,
  DividerBlock,
  HeadingBlock,
  ImageBlock,
  ProgressBlock,
  StatsBlock,
  StepsBlock,
  TableBlock,
  TextBlock,
} from "./BasicBlocks";
import { ChartBlockView } from "./Charts";
import { CodeBlock } from "./CodeBlock";
import { GraphBlockView } from "./GraphBlock";
import { HtmlBlock } from "./HtmlBlock";
import { ActionsBlock, FormBlock, OptionsBlock } from "./InteractiveBlocks";
import type { EmitFn } from "./InteractiveBlocks";

/**
 * One switch, one place to add a block type. The answer only counts if it was
 * given to this exact version of the block — if the agent rewords the question,
 * the old answer stops applying and the person can answer again.
 */
export function BlockRenderer({ block, answer, emit }: { block: Block; answer?: Answer; emit: EmitFn }) {
  const current = answer && answer.fingerprint === fingerprintOf(block) ? answer : undefined;

  let content: ReactNode;
  switch (block.type) {
    case "heading":
      content = <HeadingBlock block={block} />;
      break;
    case "text":
      content = <TextBlock block={block} />;
      break;
    case "callout":
      content = <CalloutBlock block={block} />;
      break;
    case "code":
      content = <CodeBlock code={block.code} language={block.language} filename={block.filename} caption={block.caption} />;
      break;
    case "stats":
      content = <StatsBlock block={block} />;
      break;
    case "table":
      content = <TableBlock block={block} />;
      break;
    case "chart":
      content = <ChartBlockView block={block} />;
      break;
    case "image":
      content = <ImageBlock block={block} />;
      break;
    case "graph":
      content = <GraphBlockView block={block} answer={current} emit={emit} />;
      break;
    case "html":
      content = <HtmlBlock block={block} emit={emit} />;
      break;
    case "options":
      content = <OptionsBlock block={block} answer={current} emit={emit} />;
      break;
    case "form":
      content = <FormBlock block={block} answer={current} emit={emit} />;
      break;
    case "actions":
      content = <ActionsBlock block={block} answer={current} emit={emit} />;
      break;
    case "steps":
      content = <StepsBlock block={block} />;
      break;
    case "progress":
      content = <ProgressBlock block={block} />;
      break;
    case "divider":
      content = <DividerBlock />;
      break;
  }

  return (
    <div className="animate-fade-up" data-block-id={block.id} data-block-type={block.type}>
      {content}
    </div>
  );
}
