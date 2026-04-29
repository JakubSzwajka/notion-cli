#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { Command, CommanderError } from "commander";

import { registerAuthCommands } from "./auth/commands.js";
import { registerCommentCommands } from "./commands/comment.js";
import { registerDbCommands } from "./commands/db.js";
import { registerPageCommands } from "./commands/page.js";
import { registerSearchCommand } from "./commands/search.js";
import { registerUserCommands, type NotionClientFactory } from "./commands/user.js";
import { createCliError, getExitCode, normalizeUnknownError, type CliError } from "./errors.js";
import { cliMetadata } from "./index.js";
import { createErrorEnvelope, formatJson } from "./output.js";

export type CliIo = {
  stderr: NodeJS.WritableStream;
  stdin?: NodeJS.ReadableStream;
  stdout: NodeJS.WritableStream;
};

export type CliDeps = {
  createNotionClient?: NotionClientFactory;
};

const DEFAULT_IO: CliIo = {
  stderr: process.stderr,
  stdin: process.stdin,
  stdout: process.stdout
};

export function createProgram(io: CliIo = DEFAULT_IO, env: NodeJS.ProcessEnv = process.env, deps: CliDeps = {}): Command {
  const program = new Command();

  program
    .name(cliMetadata.name)
    .description(cliMetadata.description)
    .version(cliMetadata.version, "-V, --version", "output the current version")
    .option("--json", "emit stable JSON envelopes")
    .option("--raw", "emit raw Notion API payloads where supported")
    .option("--debug", "emit redacted debug context to stderr")
    .showHelpAfterError()
    .showSuggestionAfterError()
    .exitOverride();

  registerAuthCommands(program, io, env);
  registerCommentCommands(program, io, env, deps.createNotionClient);
  registerPageCommands(program, io, env, deps.createNotionClient);
  registerDbCommands(program, io, env, deps.createNotionClient);
  registerUserCommands(program, io, env, deps.createNotionClient);
  registerSearchCommand(program, io, env, deps.createNotionClient);

  return program;
}

export async function run(
  argv: string[] = process.argv,
  io: CliIo = DEFAULT_IO,
  env: NodeJS.ProcessEnv = process.env,
  deps: CliDeps = {}
): Promise<void> {
  const program = createProgram(io, env, deps);

  const machineReadableErrorMode = argvIncludesJson(argv) || argvIncludesRaw(argv);

  configureCommandOutput(program, io, machineReadableErrorMode);

  try {
    await program.parseAsync(argv);
  } catch (error) {
    if (error instanceof CommanderError && error.exitCode === 0) {
      process.exitCode = 0;
      return;
    }

    const cliError = normalizeCliError(error, argv);
    process.exitCode = getExitCode(cliError);

    if (argvIncludesJson(argv) || argvIncludesRaw(argv)) {
      io.stderr.write(formatJson(createErrorEnvelope(cliError)));
      return;
    }

    if (error instanceof CommanderError) {
      return;
    }

    io.stderr.write(`Error: ${cliError.message}\n`);
  }
}

function configureCommandOutput(command: Command, io: CliIo, suppressErr: boolean): void {
  command.configureOutput({
    writeErr: (message) => {
      if (!suppressErr) {
        io.stderr.write(message);
      }
    },
    writeOut: (message) => io.stdout.write(message)
  });

  for (const subcommand of command.commands) {
    configureCommandOutput(subcommand, io, suppressErr);
  }
}

function argvIncludesJson(argv: string[]): boolean {
  return argv.includes("--json");
}

function argvIncludesRaw(argv: string[]): boolean {
  return argv.includes("--raw");
}

function firstPositionalArg(argv: string[]): string | undefined {
  return argv.slice(2).find((arg) => !arg.startsWith("-"));
}

function unknownCommandFromCommanderMessage(message: string): string | undefined {
  return cleanCommanderMessage(message).match(/unknown command ['‘’`](.+?)['‘’`]/i)?.[1];
}

function normalizeCliError(error: unknown, argv: string[]): CliError {
  if (error instanceof CommanderError) {
    if (error.code === "commander.unknownCommand" || error.code === "commander.excessArguments") {
      const command = unknownCommandFromCommanderMessage(error.message) ?? firstPositionalArg(argv);
      return createCliError("unknown_command", command ? `unknown command '${command}'` : "unknown command");
    }

    if (
      error.code === "commander.helpDisplayed" ||
      error.code === "commander.help" ||
      error.code === "commander.version"
    ) {
      return createCliError("internal_error", cleanCommanderMessage(error.message));
    }

    return createCliError("invalid_arguments", cleanCommanderMessage(error.message));
  }

  return normalizeUnknownError(error);
}

function cleanCommanderMessage(message: string): string {
  return message.replace(/^error: /i, "");
}

function isCliEntrypoint(): boolean {
  if (!process.argv[1]) {
    return false;
  }

  return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
}

if (isCliEntrypoint()) {
  await run();
}
