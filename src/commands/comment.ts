import { Command } from "commander";

import type { NormalizedComment } from "../contracts.js";
import { CliErrorImpl } from "../errors.js";
import { normalizeNotionError } from "../notion/errors.js";
import { createAuthenticatedNotionClient, resolvePageRef, type NotionDomainClient } from "../notion/index.js";
import { formatHumanKeyValues, formatHumanList } from "../output.js";
import { getOutputMode, type CommandIo, writeDebug, writeJsonEnvelope, writeRawEnvelope } from "./common.js";

export type NotionClientFactory = (env: NodeJS.ProcessEnv) => Promise<NotionDomainClient>;

type CreateCommentOptions = {
  text: string;
};

export function registerCommentCommands(
  program: Command,
  io: CommandIo,
  env: NodeJS.ProcessEnv = process.env,
  createClient: NotionClientFactory = createAuthenticatedNotionClient
): void {
  const comment = program.command("comment").description("list and create Notion page comments");

  comment
    .command("list")
    .description("list comments for a Notion page by id, URL, or title")
    .argument("<page-ref>", "page id, URL, or title")
    .action(async (pageRef: string) => {
      const mode = getOutputMode(program);

      try {
        writeDebug(io, mode, "comment", "starting comment list", { command: "comment list", pageRef, source: "notion.comments.list" });
        const client = await createClient(env);
        const resolved = await resolvePageRef(client, pageRef);
        const result = await client.listComments({ blockId: resolved.id });
        writeDebug(io, mode, "comment", "completed comment list", {
          command: "comment list",
          count: result.data.items.length,
          id: resolved.id,
          source: "notion.comments.list"
        });

        const data = { comments: result.data.items, pagination: result.data.pagination, resolved: resolved.ref };

        if (mode.raw) {
          writeRawEnvelope(io, result.raw, data);
          return;
        }

        if (mode.json) {
          writeJsonEnvelope(io, data);
          return;
        }

        io.stdout.write(formatComments(result.data.items));
      } catch (error) {
        throw normalizeNotionError(error);
      }
    });

  comment
    .command("create")
    .description("create a page-level comment")
    .argument("<page-ref>", "page id, URL, or title")
    .requiredOption("--text <text>", "comment text")
    .action(async (pageRef: string, options: CreateCommentOptions) => {
      const mode = getOutputMode(program);
      const text = options.text;

      try {
        if (!text.trim()) {
          throw new CliErrorImpl("invalid_arguments", "--text must not be empty.", { option: "text" });
        }

        writeDebug(io, mode, "comment", "starting comment create", { command: "comment create", pageRef, source: "notion.comments.create" });
        const client = await createClient(env);
        const resolved = await resolvePageRef(client, pageRef);
        const result = await client.createComment({
          parent: { page_id: resolved.id },
          richText: [{ text: { content: text }, type: "text" }]
        });
        writeDebug(io, mode, "comment", "completed comment create", {
          command: "comment create",
          id: result.data.id,
          pageId: resolved.id,
          source: "notion.comments.create"
        });

        const data = { comment: result.data, resolved: resolved.ref };

        if (mode.raw) {
          writeRawEnvelope(io, result.raw, data);
          return;
        }

        if (mode.json) {
          writeJsonEnvelope(io, data);
          return;
        }

        io.stdout.write(formatHumanKeyValues({
          createdTime: result.data.createdTime,
          discussionId: result.data.discussionId,
          id: result.data.id,
          parent: formatParent(result.data.parent),
          text: result.data.text
        }));
      } catch (error) {
        throw normalizeNotionError(error);
      }
    });

  comment
    .command("resolve")
    .description("unsupported: Notion public API cannot retrieve comments directly by id")
    .argument("<comment-id>", "comment id")
    .action((commentId: string) => {
      const mode = getOutputMode(program);
      writeDebug(io, mode, "comment", "comment resolve is unsupported", {
        command: "comment resolve",
        commentId,
        limitation: "Notion public API exposes comment list/create, but no retrieve-by-comment-id endpoint."
      });
      throw new CliErrorImpl(
        "unsupported_operation",
        "Comment resolution is unsupported because the Notion public API cannot retrieve a comment directly by id.",
        {
          commentId,
          documentation: "https://developers.notion.com/reference/comment-object",
          supportedAlternatives: ["comment list <page-id|url>"]
        }
      );
    });
}

function formatComments(comments: NormalizedComment[]): string {
  return formatHumanList(
    comments.map((comment) => `${comment.id}${comment.text ? ` — ${comment.text}` : ""}`),
    "No comments."
  );
}

function formatParent(parent: { id: string | null; type: string }): string {
  return parent.id ? `${parent.type}:${parent.id}` : parent.type;
}
