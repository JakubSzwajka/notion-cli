import { Command } from "commander";

import { createDebugEntry } from "../debug.js";
import { CliErrorImpl } from "../errors.js";
import { createSuccessEnvelope, formatHumanKeyValues, formatJson, type OutputMode } from "../output.js";
import { getAuthPaths, removeSavedToken, saveToken } from "./config.js";
import { redactToken, resolveAuthToken } from "./token.js";

export type AuthCommandIo = {
  stderr: NodeJS.WritableStream;
  stdin?: NodeJS.ReadableStream;
  stdout: NodeJS.WritableStream;
};

export function registerAuthCommands(program: Command, io: AuthCommandIo, env: NodeJS.ProcessEnv = process.env): void {
  const auth = program.command("auth").description("manage Notion authentication");

  auth
    .command("status")
    .description("show active auth source")
    .action(async () => {
      const mode = getOutputMode(program);
      const resolved = await resolveAuthToken(env);
      const paths = getAuthPaths(env);
      const data = {
        activeSource: resolved.source,
        authenticated: resolved.source !== "missing",
        configPath: paths.tokenFile,
        envOverridesSaved: resolved.envOverridesSaved,
        envPresent: resolved.envPresent,
        savedTokenPresent: Boolean(resolved.savedToken),
        token: redactToken(resolved.token)
      };

      writeDebug(io, mode, "resolved auth status", data);

      if (mode.json || mode.raw) {
        writeAuthEnvelope(io, mode, data);
        return;
      }

      io.stdout.write(formatHumanKeyValues({
        authenticated: data.authenticated,
        "active source": formatSource(data.activeSource, data.envOverridesSaved),
        "config path": data.configPath,
        "env present": data.envPresent,
        "saved token": data.savedTokenPresent ? "present" : "missing"
      }));
    });

  auth
    .command("login")
    .description("store a Notion API token for v1 auth")
    .option("--token <token>", "Notion API token to store")
    .action(async (options: { token?: string }) => {
      const mode = getOutputMode(program);
      const token = options.token ?? await readTokenFromStdin(io.stdin);

      if (!token || token.trim().length === 0) {
        throw new CliErrorImpl("invalid_arguments", "Provide a token with --token or pipe it on stdin.");
      }

      const saved = await saveToken(token, env);
      const paths = getAuthPaths(env);
      const envPresent = Boolean(env.NOTION_API_TOKEN?.trim());
      const data = {
        configPath: paths.tokenFile,
        envPresent,
        note: envPresent ? "NOTION_API_TOKEN is set and will override this saved token until unset." : null,
        saved: true,
        token: redactToken(saved.token),
        type: saved.type
      };

      writeDebug(io, mode, "stored auth token", data);

      if (mode.json || mode.raw) {
        writeAuthEnvelope(io, mode, data);
        return;
      }

      const warning = envPresent ? "\nWarning: NOTION_API_TOKEN is set and will override the saved token until unset.\n" : "";
      io.stdout.write(`Saved Notion token to ${paths.tokenFile}.${warning}\n`);
    });

  auth
    .command("logout")
    .description("delete the saved Notion API token")
    .action(async () => {
      const mode = getOutputMode(program);
      const removed = await removeSavedToken(env);
      const paths = getAuthPaths(env);
      const envPresent = Boolean(env.NOTION_API_TOKEN?.trim());
      const data = {
        configPath: paths.tokenFile,
        envPresent,
        note: envPresent ? "NOTION_API_TOKEN is still set and remains active." : null,
        removed
      };

      writeDebug(io, mode, "removed saved auth token", data);

      if (mode.json || mode.raw) {
        writeAuthEnvelope(io, mode, data);
        return;
      }

      const message = removed ? "Removed saved Notion token." : "No saved Notion token found.";
      const warning = envPresent ? " NOTION_API_TOKEN is still set and remains active." : "";
      io.stdout.write(`${message}${warning}\n`);
    });
}

async function readTokenFromStdin(stdin: NodeJS.ReadableStream | undefined): Promise<string | null> {
  if (!stdin || Boolean((stdin as { isTTY?: boolean }).isTTY)) {
    return null;
  }

  const chunks: Buffer[] = [];

  for await (const chunk of stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }

  return Buffer.concat(chunks).toString("utf8").trim();
}

function writeAuthEnvelope(io: AuthCommandIo, mode: OutputMode, data: Record<string, unknown>): void {
  io.stdout.write(formatJson(createSuccessEnvelope(mode.raw ? { ...data, raw: null } : data)));
}

function formatSource(source: string, envOverridesSaved: boolean): string {
  if (source === "env" && envOverridesSaved) {
    return "environment (NOTION_API_TOKEN; overrides saved token)";
  }

  if (source === "env") {
    return "environment (NOTION_API_TOKEN)";
  }

  if (source === "config") {
    return "saved token";
  }

  return "missing";
}

function getOutputMode(program: Command): OutputMode {
  const options = program.opts<{ debug?: boolean; json?: boolean; raw?: boolean }>();

  return {
    debug: Boolean(options.debug),
    json: Boolean(options.json),
    raw: Boolean(options.raw)
  };
}

function writeDebug(io: AuthCommandIo, mode: OutputMode, message: string, context: Record<string, unknown>): void {
  if (!mode.debug) {
    return;
  }

  io.stderr.write(formatJson(createDebugEntry("auth", message, context)));
}
