import { Command } from "commander";

import { normalizeNotionError } from "../notion/errors.js";
import { createAuthenticatedNotionClient, type NotionDomainClient } from "../notion/index.js";
import { formatHumanKeyValues, formatHumanList } from "../output.js";
import { getOutputMode, type CommandIo, writeDebug, writeJsonEnvelope, writeRawEnvelope } from "./common.js";

export type NotionClientFactory = (env: NodeJS.ProcessEnv) => Promise<NotionDomainClient>;

export function registerUserCommands(
  program: Command,
  io: CommandIo,
  env: NodeJS.ProcessEnv = process.env,
  createClient: NotionClientFactory = createAuthenticatedNotionClient
): void {
  const user = program.command("user").description("inspect Notion users");

  user
    .command("me")
    .description("show the authenticated Notion user")
    .action(async () => {
      const mode = getOutputMode(program);

      try {
        writeDebug(io, mode, "user", "starting user me", { command: "user me", source: "notion.users.me" });
        const client = await createClient(env);
        const result = await client.getCurrentUser();
        writeDebug(io, mode, "user", "completed user me", { command: "user me", id: result.data.id, source: "notion.users.me" });

        if (mode.raw) {
          writeRawEnvelope(io, result.raw, { user: result.data });
          return;
        }

        if (mode.json) {
          writeJsonEnvelope(io, { user: result.data });
          return;
        }

        io.stdout.write(formatHumanKeyValues({ id: result.data.id, name: result.data.name ?? "", object: result.data.object, type: result.data.type }));
      } catch (error) {
        throw normalizeNotionError(error);
      }
    });

  user
    .command("list")
    .description("list Notion workspace users")
    .action(async () => {
      const mode = getOutputMode(program);

      try {
        writeDebug(io, mode, "user", "starting user list", { command: "user list", source: "notion.users.list" });
        const client = await createClient(env);
        const result = await client.listUsers();
        writeDebug(io, mode, "user", "completed user list", {
          command: "user list",
          count: result.data.items.length,
          pagination: result.data.pagination,
          source: "notion.users.list"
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
          result.data.items.map((item) => `${item.name ?? "Unnamed"} (${item.type}) — ${item.id}`),
          "No users found."
        ));
      } catch (error) {
        throw normalizeNotionError(error);
      }
    });
}
