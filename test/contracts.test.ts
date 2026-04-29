import { describe, expect, it, vi } from "vitest";

import { apiPolicy, apiPolicySchema, NOTION_API_VERSION } from "../src/api-policy.js";
import { createProgram, run } from "../src/cli.js";
import {
  cliEnvelopeSchema,
  normalizedDatabaseRefSchema,
  normalizedPaginationSchema,
  normalizedPageRefSchema,
  normalizedUserSchema
} from "../src/contracts.js";
import { createDebugEntry, redactDebugValue } from "../src/debug.js";
import { createCliError, exitCodeByErrorCode } from "../src/errors.js";
import { createErrorEnvelope, createSuccessEnvelope, formatHumanList, formatJson } from "../src/output.js";

describe("output contracts", () => {
  it("creates stable success JSON envelopes", () => {
    const envelope = createSuccessEnvelope({ id: "page_1" });

    expect(envelope).toEqual({ data: { id: "page_1" }, ok: true });
    expect(cliEnvelopeSchema.parse(envelope)).toEqual(envelope);
    expect(formatJson(envelope)).toContain('"ok": true');
  });

  it("creates stable error JSON envelopes with exit-code mapping", () => {
    const error = createCliError("ambiguous_page_ref", "Multiple pages matched 'Tasks'", { query: "Tasks" });
    const envelope = createErrorEnvelope(error);

    expect(envelope).toEqual({
      error: {
        code: "ambiguous_page_ref",
        details: { query: "Tasks" },
        message: "Multiple pages matched 'Tasks'"
      },
      ok: false
    });
    expect(exitCodeByErrorCode.ambiguous_page_ref).toBe(3);
    expect(cliEnvelopeSchema.parse(envelope)).toEqual(envelope);
  });

  it("formats concise human lists", () => {
    expect(formatHumanList(["one", "two"])).toBe("- one\n- two\n");
    expect(formatHumanList([])).toBe("No results.\n");
  });
});

describe("debug redaction", () => {
  it("redacts sensitive keys and Notion token-shaped strings", () => {
    const redacted = redactDebugValue({
      authorization: "Bearer ntn_live_secret",
      nested: { apiKey: "secret_value", note: "token secret_abc123 appears here" },
      safe: "visible"
    });

    expect(redacted).toEqual({
      authorization: "[REDACTED]",
      nested: { apiKey: "[REDACTED]", note: "token [REDACTED] appears here" },
      safe: "visible"
    });
  });

  it("creates schema-valid redacted debug entries", () => {
    const entry = createDebugEntry("auth", "resolved token", { token: "ntn_live_secret" }, new Date("2026-04-29T18:00:00.000Z"));

    expect(entry).toEqual({
      context: { token: "[REDACTED]" },
      message: "resolved token",
      namespace: "auth",
      timestamp: "2026-04-29T18:00:00.000Z"
    });
  });
});

describe("normalized schemas and API policy", () => {
  it("defines a pinned Notion API version, pagination policy, and retry policy", () => {
    expect(NOTION_API_VERSION).toBe("2022-06-28");
    expect(apiPolicySchema.parse(apiPolicy)).toEqual(apiPolicy);
    expect(apiPolicy.pagination.defaultPageSize).toBe(100);
    expect(apiPolicy.retry.retryableStatusCodes).toContain(429);
  });

  it("validates normalized output schemas", () => {
    expect(
      normalizedPageRefSchema.parse({
        id: "page-id",
        object: "page",
        parent: { id: null, type: "workspace" },
        title: "Tasks",
        url: "https://notion.so/page-id"
      })
    ).toMatchObject({ object: "page", title: "Tasks" });

    expect(
      normalizedDatabaseRefSchema.parse({
        id: "database-id",
        object: "database",
        parent: { id: "page-id", type: "page" },
        title: "Projects",
        url: null
      })
    ).toMatchObject({ object: "database", title: "Projects" });

    expect(
      normalizedUserSchema.parse({
        avatarUrl: null,
        id: "user-id",
        name: null,
        object: "user",
        type: "bot"
      })
    ).toMatchObject({ object: "user", type: "bot" });

    expect(
      normalizedPaginationSchema.parse({
        hasMore: false,
        nextCursor: null,
        pageSize: 100,
        totalFetched: 0
      })
    ).toMatchObject({ hasMore: false });
  });
});

describe("CLI global parsing", () => {
  it("registers global json/raw/debug flags", () => {
    const help = createProgram().helpInformation();

    expect(help).toContain("--json");
    expect(help).toContain("--raw");
    expect(help).toContain("--debug");
  });

  it("emits only a JSON error envelope for unknown commands when --json is present", async () => {
    const stderr = { write: vi.fn() };
    const stdout = { write: vi.fn() };
    const previousExitCode = process.exitCode;

    await run(["node", "notion-cli", "missing", "--json"], { stderr: stderr as never, stdout: stdout as never });

    expect(stderr.write).toHaveBeenCalledTimes(1);
    const output = stderr.write.mock.calls[0]?.[0] ?? "";
    const payload = JSON.parse(output);

    expect(output.trim()).toBe(JSON.stringify(payload, null, 2));
    expect(payload).toMatchObject({
      error: { code: "unknown_command", details: {}, message: "unknown command 'missing'" },
      ok: false
    });
    expect(process.exitCode).toBe(2);

    process.exitCode = previousExitCode;
  });

  it("emits only a JSON error envelope for unknown commands when --raw is present", async () => {
    const stderr = { write: vi.fn() };
    const stdout = { write: vi.fn() };
    const previousExitCode = process.exitCode;

    await run(["node", "notion-cli", "missing", "--raw"], { stderr: stderr as never, stdout: stdout as never });

    expect(stderr.write).toHaveBeenCalledTimes(1);
    expect(JSON.parse(stderr.write.mock.calls[0]?.[0] ?? "{}")).toMatchObject({
      error: { code: "unknown_command", details: {}, message: "unknown command 'missing'" },
      ok: false
    });
    expect(process.exitCode).toBe(2);

    process.exitCode = previousExitCode;
  });

  it("reports the failing token for nested unknown subcommands", async () => {
    const stderr = { write: vi.fn() };
    const stdout = { write: vi.fn() };
    const previousExitCode = process.exitCode;

    await run(["node", "notion-cli", "auth", "nope", "--json"], { stderr: stderr as never, stdout: stdout as never });

    expect(stderr.write).toHaveBeenCalledTimes(1);
    expect(JSON.parse(stderr.write.mock.calls[0]?.[0] ?? "{}")).toMatchObject({
      error: { code: "unknown_command", details: {}, message: "unknown command 'nope'" },
      ok: false
    });

    process.exitCode = previousExitCode;
  });
});
