import { Command } from "commander";

import { CliErrorImpl } from "../errors.js";
import { normalizeNotionError } from "../notion/errors.js";
import { createAuthenticatedNotionClient, type NotionDomainClient } from "../notion/index.js";
import type { NotionSearchFilter } from "../notion/types.js";
import { formatHumanList } from "../output.js";
import { getOutputMode, type CommandIo, writeDebug, writeJsonEnvelope, writeRawEnvelope } from "./common.js";

export type NotionClientFactory = (env: NodeJS.ProcessEnv) => Promise<NotionDomainClient>;

type SearchOptions = {
  type?: string;
};

export function registerSearchCommand(
  program: Command,
  io: CommandIo,
  env: NodeJS.ProcessEnv = process.env,
  createClient: NotionClientFactory = createAuthenticatedNotionClient
): void {
  program
    .command("search")
    .description("search pages and databases")
    .argument("<query>", "search query")
    .option("--type <type>", "filter by object type: page or database")
    .action(async (query: string, options: SearchOptions) => {
      const mode = getOutputMode(program);
      const type = parseSearchType(options.type);

      try {
        writeDebug(io, mode, "search", "starting search", { command: "search", query, source: "notion.search", type: type ?? "all" });
        const client = await createClient(env);
        const filter: NotionSearchFilter = { query, ...(type ? { type } : {}) };
        const result = await client.search(filter);
        writeDebug(io, mode, "search", "completed search", {
          command: "search",
          count: result.data.items.length,
          pagination: result.data.pagination,
          source: "notion.search",
          type: type ?? "all"
        });

        if (mode.raw) {
          writeRawEnvelope(io, result.raw, result.data);
          return;
        }

        if (mode.json) {
          writeJsonEnvelope(io, result.data);
          return;
        }

        io.stdout.write(formatHumanList(
          result.data.items.map((item) => {
            const parent = item.parent.id ? `${item.parent.type}:${item.parent.id}` : item.parent.type;
            const url = item.url ? ` ${item.url}` : "";
            return `${item.object} ${item.title} — ${item.id} — parent ${parent}${url}`;
          }),
          "No results found."
        ));
      } catch (error) {
        throw normalizeNotionError(error);
      }
    });
}

function parseSearchType(type: string | undefined): "database" | "page" | undefined {
  if (!type) {
    return undefined;
  }

  if (type === "database" || type === "page") {
    return type;
  }

  throw new CliErrorImpl("invalid_arguments", "--type must be 'page' or 'database'.", { type });
}
