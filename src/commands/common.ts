import { Command } from "commander";

import { createDebugEntry } from "../debug.js";
import { createSuccessEnvelope, formatJson, type OutputMode } from "../output.js";

export type CommandIo = {
  stderr: NodeJS.WritableStream;
  stdout: NodeJS.WritableStream;
};

export function getOutputMode(program: Command): OutputMode {
  const options = program.opts<{ debug?: boolean; json?: boolean; raw?: boolean }>();

  return {
    debug: Boolean(options.debug),
    json: Boolean(options.json),
    raw: Boolean(options.raw)
  };
}

export function writeDebug(
  io: CommandIo,
  mode: OutputMode,
  namespace: string,
  message: string,
  context: Record<string, unknown>
): void {
  if (!mode.debug) {
    return;
  }

  io.stderr.write(formatJson(createDebugEntry(namespace, message, context)));
}

export function writeJsonEnvelope(io: CommandIo, data: Record<string, unknown>): void {
  io.stdout.write(formatJson(createSuccessEnvelope(data)));
}

export function writeRawEnvelope(io: CommandIo, raw: unknown, data: Record<string, unknown> = {}): void {
  writeJsonEnvelope(io, { ...data, raw });
}
