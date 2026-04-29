import { readFile } from "node:fs/promises";

import { Command } from "commander";

import { CliErrorImpl } from "../errors.js";
import { normalizeNotionError } from "../notion/errors.js";
import { createAuthenticatedNotionClient, resolveDatabaseRef, type NotionDomainClient } from "../notion/index.js";
import type { NotionRawObject } from "../notion/types.js";
import { formatHumanKeyValues, formatHumanList } from "../output.js";
import { getOutputMode, type CommandIo, writeDebug, writeJsonEnvelope, writeRawEnvelope } from "./common.js";
import type { NotionClientFactory } from "./user.js";

type QueryOptions = {
  filter?: string;
  sort?: string;
  sorts?: string;
};

export function registerDbCommands(
  program: Command,
  io: CommandIo,
  env: NodeJS.ProcessEnv = process.env,
  createClient: NotionClientFactory = createAuthenticatedNotionClient
): void {
  const db = program.command("db").description("inspect and query Notion databases");

  db
    .command("list")
    .description("list databases visible to the integration")
    .action(async () => {
      const mode = getOutputMode(program);

      try {
        writeDebug(io, mode, "db", "starting db list", { command: "db list", source: "notion.search", type: "database" });
        const client = await createClient(env);
        const result = await client.search({ type: "database" });
        writeDebug(io, mode, "db", "completed db list", {
          command: "db list",
          count: result.data.items.length,
          pagination: result.data.pagination,
          source: "notion.search",
          type: "database"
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
            return `${item.title} — ${item.id} — parent ${parent}${url}`;
          }),
          "No databases found."
        ));
      } catch (error) {
        throw normalizeNotionError(error);
      }
    });

  db
    .command("schema")
    .description("show a normalized database schema")
    .argument("<ref>", "database ID, URL, or name")
    .action(async (ref: string) => {
      const mode = getOutputMode(program);

      try {
        writeDebug(io, mode, "db", "starting db schema", { command: "db schema", ref, source: "notion.databases.retrieve" });
        const client = await createClient(env);
        const resolved = await resolveDatabaseRef(client, ref);
        writeDebug(io, mode, "db", "resolved database ref", { command: "db schema", databaseId: resolved.id, ref: resolved.ref });
        const result = await client.retrieveDatabase(resolved.id);
        writeDebug(io, mode, "db", "completed db schema", {
          command: "db schema",
          databaseId: resolved.id,
          propertyCount: result.data.properties.length,
          source: "notion.databases.retrieve"
        });

        if (mode.raw) {
          writeRawEnvelope(io, result.raw, result.data);
          return;
        }

        if (mode.json) {
          writeJsonEnvelope(io, result.data);
          return;
        }

        io.stdout.write(formatSchemaHuman(result.data));
      } catch (error) {
        throw normalizeNotionError(error);
      }
    });

  db
    .command("query")
    .description("query a database")
    .argument("<ref>", "database ID, URL, or name")
    .option("--filter <path>", "JSON file containing a Notion database filter")
    .option("--sort <path>", "JSON file containing a Notion database sort or sorts array")
    .option("--sorts <path>", "JSON file containing a Notion database sorts array")
    .action(async (ref: string, options: QueryOptions) => {
      const mode = getOutputMode(program);

      try {
        const filter = options.filter ? await loadJsonObject(options.filter, "--filter") : undefined;
        const sortsPath = options.sorts ?? options.sort;
        const sorts = sortsPath ? await loadSortsJson(sortsPath, options.sorts ? "--sorts" : "--sort") : undefined;

        writeDebug(io, mode, "db", "starting db query", {
          command: "db query",
          filterPath: options.filter,
          hasFilter: Boolean(filter),
          hasSorts: Boolean(sorts),
          ref,
          sortPath: sortsPath,
          source: "notion.databases.query"
        });
        const client = await createClient(env);
        const resolved = await resolveDatabaseRef(client, ref);
        writeDebug(io, mode, "db", "resolved database ref", { command: "db query", databaseId: resolved.id, ref: resolved.ref });
        const result = await client.queryDatabase({ databaseId: resolved.id, ...(filter ? { filter } : {}), ...(sorts ? { sorts } : {}) });
        writeDebug(io, mode, "db", "completed db query", {
          command: "db query",
          count: result.data.items.length,
          databaseId: resolved.id,
          pagination: result.data.pagination,
          source: "notion.databases.query"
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
          result.data.items.map((item) => `${item.title} — ${item.id}${item.url ? ` ${item.url}` : ""}`),
          "No pages matched."
        ));
      } catch (error) {
        throw normalizeNotionError(error);
      }
    });
}

async function loadJson(path: string, flag: string): Promise<unknown> {
  try {
    const content = await readFile(path, "utf8");
    return JSON.parse(content) as unknown;
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new CliErrorImpl("invalid_arguments", `${flag} file is not valid JSON: ${path}`, { flag, path });
    }

    const message = error instanceof Error ? error.message : "Unable to read file.";
    throw new CliErrorImpl("invalid_arguments", `Unable to read ${flag} file '${path}': ${message}`, { flag, path });
  }
}

async function loadJsonObject(path: string, flag: string): Promise<NotionRawObject> {
  const value = await loadJson(path, flag);

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new CliErrorImpl("invalid_arguments", `${flag} file must contain a JSON object.`, { flag, path });
  }

  return value as NotionRawObject;
}

async function loadSortsJson(path: string, flag: string): Promise<NotionRawObject[]> {
  const value = await loadJson(path, flag);

  if (Array.isArray(value)) {
    if (value.every((item) => item && typeof item === "object" && !Array.isArray(item))) {
      return value as NotionRawObject[];
    }

    throw new CliErrorImpl("invalid_arguments", `${flag} file must contain a JSON object or an array of JSON objects.`, { flag, path });
  }

  if (value && typeof value === "object") {
    return [value as NotionRawObject];
  }

  throw new CliErrorImpl("invalid_arguments", `${flag} file must contain a JSON object or an array of JSON objects.`, { flag, path });
}

function formatSchemaHuman(schema: Awaited<ReturnType<NotionDomainClient["retrieveDatabase"]>>["data"]): string {
  return `${formatHumanKeyValues({ id: schema.database.id, title: schema.database.title, url: schema.database.url })}${formatHumanList(
    schema.properties.map((property) => `${property.name} (${property.type}) — ${property.id}`),
    "No properties found."
  )}`;
}
