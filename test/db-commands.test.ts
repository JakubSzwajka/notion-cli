import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { run } from "../src/cli.js";
import { CliErrorImpl } from "../src/errors.js";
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

function databaseRef(id = "db_1", title = "Projects") {
  return {
    id,
    object: "database" as const,
    parent: { id: "parent_page", type: "page" as const },
    title,
    url: `https://www.notion.so/${id}`
  };
}

function pageRef(id = "page_1", title = "Task A") {
  return {
    id,
    object: "page" as const,
    parent: { id: "db_1", type: "database" as const },
    title,
    url: `https://www.notion.so/${id}`
  };
}

function schema(id = "db_1") {
  return {
    database: databaseRef(id),
    properties: [
      { id: "title", name: "Name", raw: { id: "title", title: {}, type: "title" }, type: "title" },
      { id: "status", name: "Status", options: [{ color: "green", id: "open", name: "Open" }], raw: { id: "status", status: {}, type: "status" }, type: "status" }
    ]
  };
}

function createClient(overrides: Partial<NotionDomainClient> = {}) {
  return {
    queryDatabase: vi.fn(async () => ({
      data: {
        items: [pageRef()],
        pagination: { hasMore: false, nextCursor: null, pageSize: 100, totalFetched: 1 }
      },
      raw: [{ results: [{ id: "page_1" }] }]
    })),
    retrieveDatabase: vi.fn(async (id: string) => ({
      data: schema(id),
      raw: { id, object: "database", properties: { Name: { type: "title" } } }
    })),
    search: vi.fn(async () => ({
      data: {
        items: [databaseRef()],
        pagination: { hasMore: false, nextCursor: null, pageSize: 100, totalFetched: 1 }
      },
      raw: [{ results: [{ id: "db_1" }] }]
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

async function jsonFile(name: string, value: unknown): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "notion-cli-db-"));
  const path = join(dir, name);
  await writeFile(path, JSON.stringify(value), "utf8");
  return path;
}

describe("db commands", () => {
  it("lists database refs through search", async () => {
    const client = createClient();
    const { io } = await runCli(["--json", "db", "list"], client);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(client.search).toHaveBeenCalledWith({ type: "database" });
    expect(payload.data.items).toEqual([databaseRef()]);
  });

  it("prints normalized database schema", async () => {
    const client = createClient();
    const { io } = await runCli(["--json", "db", "schema", "Projects"], client);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(client.search).toHaveBeenCalledWith({ query: "Projects", type: "database" });
    expect(client.retrieveDatabase).toHaveBeenCalledWith("db_1");
    expect(payload.data).toMatchObject({ database: { id: "db_1", title: "Projects" }, properties: [{ name: "Name", type: "title" }, { name: "Status", type: "status" }] });
  });

  it("loads query filter and sorts payloads from JSON files", async () => {
    const filterPath = await jsonFile("filter.json", { property: "Status", status: { equals: "Open" } });
    const sortPath = await jsonFile("sort.json", [{ direction: "ascending", property: "Name" }]);
    const client = createClient();
    const { io } = await runCli(["--json", "db", "query", "Projects", "--filter", filterPath, "--sort", sortPath], client);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(client.queryDatabase).toHaveBeenCalledWith({
      databaseId: "db_1",
      filter: { property: "Status", status: { equals: "Open" } },
      sorts: [{ direction: "ascending", property: "Name" }]
    });
    expect(payload.data.items).toEqual([pageRef()]);
  });

  it("passes paginated query results through", async () => {
    const client = createClient({
      queryDatabase: vi.fn(async () => ({
        data: {
          items: [pageRef("page_1"), pageRef("page_2", "Task B")],
          pagination: { hasMore: false, nextCursor: null, pageSize: 100, totalFetched: 2 }
        },
        raw: [{ results: [{ id: "page_1" }] }, { results: [{ id: "page_2" }] }]
      }))
    });
    const { io } = await runCli(["--json", "db", "query", "Projects"], client);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(payload.data.pagination.totalFetched).toBe(2);
    expect(payload.data.items).toHaveLength(2);
  });

  it("returns ambiguous database refs from the shared resolver", async () => {
    const client = createClient({
      search: vi.fn(async () => ({
        data: {
          items: [databaseRef("db_1", "Projects"), databaseRef("db_2", "Projects")],
          pagination: { hasMore: false, nextCursor: null, pageSize: 100, totalFetched: 2 }
        },
        raw: []
      }))
    });
    const { exitCode, io } = await runCli(["--json", "db", "schema", "Projects"], client);
    const payload = JSON.parse(lastWrite(io.stderr.write));

    expect(exitCode).toBe(3);
    expect(payload).toMatchObject({ error: { code: "ambiguous_database_ref" }, ok: false });
  });

  it("prints raw query payload in an ok envelope", async () => {
    const { io } = await runCli(["--raw", "db", "query", "Projects"]);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(payload).toMatchObject({ data: { items: [pageRef()], raw: [{ results: [{ id: "page_1" }] }] }, ok: true });
  });

  it("emits redacted debug context", async () => {
    const filterPath = await jsonFile("secret_filter.json", { property: "Token", rich_text: { equals: "secret_abc123456" } });
    const { io } = await runCli(["--debug", "db", "query", "Projects", "--filter", filterPath]);
    const debug = io.stderr.write.mock.calls.map((call) => call[0]).join("\n");

    expect(debug).toContain("starting db query");
    expect(debug).toContain("completed db query");
    expect(debug).not.toContain("secret_abc123456");
  });

  it("reports invalid JSON file loading as invalid arguments", async () => {
    const dir = await mkdtemp(join(tmpdir(), "notion-cli-db-"));
    const path = join(dir, "bad.json");
    await writeFile(path, "{not json", "utf8");
    const { exitCode, io } = await runCli(["--json", "db", "query", "Projects", "--filter", path]);
    const payload = JSON.parse(lastWrite(io.stderr.write));

    expect(exitCode).toBe(2);
    expect(payload).toMatchObject({ error: { code: "invalid_arguments" }, ok: false });
  });

  it("normalizes API errors", async () => {
    const client = createClient({ retrieveDatabase: vi.fn(async () => { throw new CliErrorImpl("notion_api_error", "Notion exploded"); }) });
    const { exitCode, io } = await runCli(["--json", "db", "schema", "Projects"], client);
    const payload = JSON.parse(lastWrite(io.stderr.write));

    expect(exitCode).toBe(5);
    expect(payload).toMatchObject({ error: { code: "notion_api_error", message: "Notion exploded" }, ok: false });
  });
});
