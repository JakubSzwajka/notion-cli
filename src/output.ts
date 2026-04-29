import { z } from "zod";

import {
  cliErrorEnvelopeSchema,
  cliSuccessEnvelopeSchema,
  type CliErrorEnvelope,
  type CliSuccessEnvelope
} from "./contracts.js";
import { type CliError } from "./errors.js";

export type OutputMode = {
  debug: boolean;
  json: boolean;
  raw: boolean;
};

export const outputModeSchema = z.object({
  debug: z.boolean().default(false),
  json: z.boolean().default(false),
  raw: z.boolean().default(false)
});

export function createSuccessEnvelope(data: Record<string, unknown> = {}): CliSuccessEnvelope {
  return cliSuccessEnvelopeSchema.parse({ data, ok: true });
}

export function createErrorEnvelope(error: CliError): CliErrorEnvelope {
  return cliErrorEnvelopeSchema.parse({ error, ok: false });
}

export function formatJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function formatHumanList(items: string[], emptyMessage = "No results."): string {
  if (items.length === 0) {
    return `${emptyMessage}\n`;
  }

  return `${items.map((item) => `- ${item}`).join("\n")}\n`;
}

export function formatHumanKeyValues(values: Record<string, string | number | boolean | null | undefined>): string {
  const lines = Object.entries(values)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}: ${value ?? ""}`);

  return `${lines.join("\n")}\n`;
}
