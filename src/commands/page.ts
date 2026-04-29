import { Command } from "commander";

import type { NormalizedBlock } from "../contracts.js";
import { normalizeNotionError } from "../notion/errors.js";
import { createAuthenticatedNotionClient, resolvePageRef, type NotionDomainClient } from "../notion/index.js";
import { formatHumanKeyValues } from "../output.js";
import { getOutputMode, type CommandIo, writeDebug, writeJsonEnvelope, writeRawEnvelope } from "./common.js";

export type NotionClientFactory = (env: NodeJS.ProcessEnv) => Promise<NotionDomainClient>;

type RenderedBlock = NormalizedBlock & {
  children?: RenderedBlock[];
};

type BlockReadResult = {
  blocks: RenderedBlock[];
  pagination: {
    hasMore: boolean;
    nextCursor: string | null;
    pageSize: number;
    totalFetched: number;
  };
  raw: unknown[];
};

const CHILD_RECURSION_DEPTH = 1;

export function registerPageCommands(
  program: Command,
  io: CommandIo,
  env: NodeJS.ProcessEnv = process.env,
  createClient: NotionClientFactory = createAuthenticatedNotionClient
): void {
  const page = program.command("page").description("inspect Notion pages");

  page
    .command("get")
    .description("retrieve a Notion page by id, URL, or title")
    .argument("<ref>", "page id, URL, or title")
    .action(async (ref: string) => {
      const mode = getOutputMode(program);

      try {
        writeDebug(io, mode, "page", "starting page get", { command: "page get", ref, source: "notion.pages.retrieve" });
        const client = await createClient(env);
        const resolved = await resolvePageRef(client, ref);
        const result = await client.retrievePage(resolved.id);
        writeDebug(io, mode, "page", "completed page get", { command: "page get", id: result.data.page.id, source: "notion.pages.retrieve" });

        const data = { page: result.data.page, properties: result.data.properties, resolved: resolved.ref };

        if (mode.raw) {
          writeRawEnvelope(io, result.raw, data);
          return;
        }

        if (mode.json) {
          writeJsonEnvelope(io, data);
          return;
        }

        io.stdout.write(formatHumanKeyValues({
          id: result.data.page.id,
          parent: formatParent(result.data.page.parent),
          title: result.data.page.title,
          url: result.data.page.url
        }));
      } catch (error) {
        throw normalizeNotionError(error);
      }
    });

  page
    .command("read")
    .description("read page content as markdown-ish text")
    .argument("<ref>", "page id, URL, or title")
    .action(async (ref: string) => {
      const mode = getOutputMode(program);

      try {
        writeDebug(io, mode, "page", "starting page read", { command: "page read", maxDepth: CHILD_RECURSION_DEPTH, ref, source: "notion.blocks.children.list" });
        const client = await createClient(env);
        const resolved = await resolvePageRef(client, ref);
        const pageResult = await client.retrievePage(resolved.id);
        const blockResult = await readBlocks(client, resolved.id, CHILD_RECURSION_DEPTH);
        const markdown = renderPage(pageResult.data.page.title, blockResult.blocks);
        writeDebug(io, mode, "page", "completed page read", {
          blocks: blockResult.blocks.length,
          command: "page read",
          id: pageResult.data.page.id,
          source: "notion.blocks.children.list"
        });

        const data = {
          blocks: blockResult.blocks,
          markdown,
          maxDepth: CHILD_RECURSION_DEPTH,
          page: pageResult.data.page,
          pagination: blockResult.pagination,
          resolved: resolved.ref
        };

        if (mode.raw) {
          writeRawEnvelope(io, { blocks: blockResult.raw, page: pageResult.raw }, data);
          return;
        }

        if (mode.json) {
          writeJsonEnvelope(io, data);
          return;
        }

        io.stdout.write(`${markdown}\n`);
      } catch (error) {
        throw normalizeNotionError(error);
      }
    });
}

async function readBlocks(client: NotionDomainClient, blockId: string, depth: number): Promise<BlockReadResult> {
  const result = await client.listBlockChildren({ blockId });
  const raw = [...result.raw];
  const blocks: RenderedBlock[] = [];

  for (const block of result.data.items) {
    const rendered: RenderedBlock = { ...block };

    if (block.hasChildren && depth > 0) {
      const childResult = await readBlocks(client, block.id, depth - 1);
      rendered.children = childResult.blocks;
      raw.push(...childResult.raw);
    }

    blocks.push(rendered);
  }

  return { blocks, pagination: result.data.pagination, raw };
}

function renderPage(title: string, blocks: RenderedBlock[]): string {
  const lines = [`# ${title}`, "", ...blocks.flatMap((block) => renderBlock(block, 0))];
  return trimTrailingBlankLines(lines).join("\n");
}

function renderBlock(block: RenderedBlock, indent: number): string[] {
  const prefix = "  ".repeat(indent);
  const text = block.plainText;
  const lines: string[] = [];

  switch (block.type) {
    case "paragraph":
      if (text) {
        lines.push(`${prefix}${text}`);
      }
      break;
    case "heading_1":
      lines.push(`${prefix}# ${text}`);
      break;
    case "heading_2":
      lines.push(`${prefix}## ${text}`);
      break;
    case "heading_3":
      lines.push(`${prefix}### ${text}`);
      break;
    case "bulleted_list_item":
      lines.push(`${prefix}- ${text}`);
      break;
    case "numbered_list_item":
      lines.push(`${prefix}1. ${text}`);
      break;
    case "to_do":
      lines.push(`${prefix}- [ ] ${text}`);
      break;
    case "quote":
      lines.push(`${prefix}> ${text}`);
      break;
    case "callout":
      lines.push(`${prefix}> ${text}`);
      break;
    case "code":
      lines.push(`${prefix}\`\`\``, `${prefix}${text}`, `${prefix}\`\`\``);
      break;
    case "divider":
      lines.push(`${prefix}---`);
      break;
    case "child_page":
      lines.push(`${prefix}[[${text || "Untitled child page"}]]`);
      break;
    case "bookmark":
    case "embed":
    case "equation":
    case "file":
    case "image":
    case "link_preview":
    case "pdf":
    case "video":
      lines.push(`${prefix}[Unsupported ${block.type}${text ? `: ${text}` : ""}]`);
      break;
    default:
      lines.push(`${prefix}[Unsupported ${block.type}${text ? `: ${text}` : ""}]`);
      break;
  }

  if (block.children?.length) {
    lines.push(...block.children.flatMap((child) => renderBlock(child, indent + 1)));
  } else if (block.hasChildren) {
    lines.push(`${prefix}  [Children omitted: max depth ${CHILD_RECURSION_DEPTH}]`);
  }

  return lines;
}

function formatParent(parent: { id: string | null; type: string }): string {
  return parent.id ? `${parent.type}:${parent.id}` : parent.type;
}

function trimTrailingBlankLines(lines: string[]): string[] {
  let end = lines.length;
  while (end > 0 && lines[end - 1] === "") {
    end -= 1;
  }
  return lines.slice(0, end);
}
