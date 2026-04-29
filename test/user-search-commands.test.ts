import { describe, expect, it, vi } from "vitest";

import { run } from "../src/cli.js";
import type { NotionDomainClient } from "../src/notion/index.js";

function createIo() {
  return {
    stderr: { write: vi.fn() },
    stdout: { write: vi.fn() }
  };
}

function lastWrite(write: ReturnType<typeof vi.fn>): string {
  return write.mock.calls.at(-1)?.[0] ?? "";
}

function pageRef(id = "page_1") {
  return {
    id,
    object: "page" as const,
    parent: { id: "db_1", type: "database" as const },
    title: "Task A",
    url: `https://www.notion.so/${id}`
  };
}

function databaseRef() {
  return {
    id: "db_1",
    object: "database" as const,
    parent: { id: "parent_page", type: "page" as const },
    title: "Projects",
    url: "https://www.notion.so/db_1"
  };
}

function createClient(overrides: Partial<NotionDomainClient> = {}) {
  return {
    getCurrentUser: vi.fn(async () => ({
      data: { avatarUrl: null, id: "user_1", name: "Bot", object: "user", type: "bot" },
      raw: { avatar_url: null, id: "user_1", name: "Bot", object: "user", type: "bot" }
    })),
    listUsers: vi.fn(async () => ({
      data: {
        items: [{ avatarUrl: null, id: "user_1", name: "Bot", object: "user", type: "bot" }],
        pagination: { hasMore: false, nextCursor: null, pageSize: 100, totalFetched: 1 }
      },
      raw: [{ results: [{ id: "user_1" }] }]
    })),
    search: vi.fn(async () => ({
      data: {
        items: [pageRef(), databaseRef()],
        pagination: { hasMore: false, nextCursor: null, pageSize: 100, totalFetched: 2 }
      },
      raw: [{ results: [{ id: "page_1" }, { id: "db_1" }] }]
    })),
    ...overrides
  } as unknown as NotionDomainClient;
}

async function runCli(argv: string[], client: NotionDomainClient = createClient()) {
  const io = createIo();
  const previousExitCode = process.exitCode;
  const createNotionClient = vi.fn(async () => client);

  await run(["node", "notion-cli", ...argv], io as never, {}, { createNotionClient });

  const exitCode = process.exitCode;
  process.exitCode = previousExitCode;

  return { createNotionClient, exitCode, io };
}

describe("user commands", () => {
  it("prints current user as JSON", async () => {
    const { io } = await runCli(["--json", "user", "me"]);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(payload).toEqual({
      data: { user: { avatarUrl: null, id: "user_1", name: "Bot", object: "user", type: "bot" } },
      ok: true
    });
  });

  it("prints current user in human mode", async () => {
    const { io } = await runCli(["user", "me"]);

    expect(lastWrite(io.stdout.write)).toContain("name: Bot");
    expect(lastWrite(io.stdout.write)).toContain("id: user_1");
  });

  it("prints raw current user payload in an ok envelope", async () => {
    const { io } = await runCli(["--raw", "user", "me"]);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(payload).toMatchObject({ data: { raw: { id: "user_1" }, user: { id: "user_1" } }, ok: true });
  });

  it("lists users when requested", async () => {
    const { io } = await runCli(["--json", "user", "list"]);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(payload.data.items).toEqual([{ avatarUrl: null, id: "user_1", name: "Bot", object: "user", type: "bot" }]);
  });
});

describe("search command", () => {
  it("filters page searches through the Notion domain client", async () => {
    const client = createClient();
    const { io } = await runCli(["--json", "search", "Task", "--type", "page"], client);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(client.search).toHaveBeenCalledWith({ query: "Task", type: "page" });
    expect(payload.data.items).toEqual([pageRef(), databaseRef()]);
  });

  it("filters database searches through the Notion domain client", async () => {
    const client = createClient();

    await runCli(["--json", "search", "Projects", "--type", "database"], client);

    expect(client.search).toHaveBeenCalledWith({ query: "Projects", type: "database" });
  });

  it("prints a useful empty human result", async () => {
    const client = createClient({
      search: vi.fn(async () => ({
        data: { items: [], pagination: { hasMore: false, nextCursor: null, pageSize: 100, totalFetched: 0 } },
        raw: [{ results: [] }]
      }))
    });
    const { io } = await runCli(["search", "Missing"], client);

    expect(lastWrite(io.stdout.write)).toBe("No results found.\n");
  });

  it("prints concise human search results with parent info", async () => {
    const { io } = await runCli(["search", "Task"]);
    const output = lastWrite(io.stdout.write);

    expect(output).toContain("page Task A — page_1 — parent database:db_1 https://www.notion.so/page_1");
    expect(output).toContain("database Projects — db_1 — parent page:parent_page https://www.notion.so/db_1");
  });

  it("prints raw search payload in an ok envelope", async () => {
    const { io } = await runCli(["--raw", "search", "Task"]);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(payload).toMatchObject({ data: { items: [pageRef(), databaseRef()], raw: [{ results: [{ id: "page_1" }, { id: "db_1" }] }] }, ok: true });
  });

  it("emits redacted debug context with command and source", async () => {
    const { io } = await runCli(["--debug", "search", "secret_token_123456"]);
    const debug = io.stderr.write.mock.calls.map((call) => call[0]).join("\n");

    expect(debug).toContain("starting search");
    expect(debug).toContain("completed search");
    expect(debug).toContain("notion.search");
    expect(debug).not.toContain("secret_token_123456");
  });

  it("normalizes API errors", async () => {
    const client = createClient({ search: vi.fn(async () => { throw new Error("Notion exploded"); }) });
    const { exitCode, io } = await runCli(["--json", "search", "Task"], client);
    const payload = JSON.parse(lastWrite(io.stderr.write));

    expect(exitCode).toBe(5);
    expect(payload).toMatchObject({ error: { code: "notion_api_error", message: "Notion exploded" }, ok: false });
  });

  it("rejects invalid search type", async () => {
    const { exitCode, io } = await runCli(["--json", "search", "Task", "--type", "block"]);
    const payload = JSON.parse(lastWrite(io.stderr.write));

    expect(exitCode).toBe(2);
    expect(payload).toMatchObject({ error: { code: "invalid_arguments" }, ok: false });
  });
});
