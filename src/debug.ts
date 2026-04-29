import { debugEntrySchema } from "./contracts.js";

const REDACTED = "[REDACTED]";
const SECRET_KEY_PATTERN = /(authorization|cookie|token|secret|password|api[_-]?key|access[_-]?token|refresh[_-]?token)/i;
const NOTION_TOKEN_PATTERN = /\b(?:ntn|secret)_[A-Za-z0-9._-]+\b/g;
const BEARER_PATTERN = /Bearer\s+[^\s,;]+/gi;

export type DebugEntry = {
  context: Record<string, unknown>;
  message: string;
  namespace: string;
  timestamp: string;
};

export function redactDebugValue(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replace(BEARER_PATTERN, `Bearer ${REDACTED}`).replace(NOTION_TOKEN_PATTERN, REDACTED);
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactDebugValue(item));
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entryValue]) => [
        key,
        SECRET_KEY_PATTERN.test(key) ? REDACTED : redactDebugValue(entryValue)
      ])
    );
  }

  return value;
}

export function createDebugEntry(
  namespace: string,
  message: string,
  context: Record<string, unknown> = {},
  now: Date = new Date()
): DebugEntry {
  return debugEntrySchema.parse({
    context: redactDebugValue(context),
    message,
    namespace,
    timestamp: now.toISOString()
  });
}
