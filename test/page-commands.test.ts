import { describe, expect, it, vi } from "vitest";

import { run } from "../src/cli.js";
import { CliErrorImpl } from "../src/errors.js";
import type { NotionDomainClient } from "../src/notion/index.js";

const PAGE_ID = "11111111-1111-1111-1111-111111111111";
const CHILD_ID = "22222222-2222-2222-2222-222222222222";

function createIo() {
  return {
    stderr: { write: vi.fn() },
    stdout: { write: vi.fn() }
  };
}

function lastWrite(write: ReturnType<typeof vi.fn>): string {
  return write.mock.calls.at(-1)?.[0] ?? "";
}

function pageRef(id = PAGE_ID, title = "Task A") {
  return {
    id,
    object: "page" as const,
    parent: { id: "db_1", type: "database" as const },
    title,
    url: `https://www.notion.so/${id.replaceAll("-", "")}`
  };
}

function pageResult(id = PAGE_ID, title = "Task A") {
  return {
    data: {
      page: pageRef(id, title),
      properties: {
        Name: { id: "title", title: [{ plain_text: title }], type: "title" }
      }
    },
    raw: { id, object: "page", properties: { Name: { type: "title" } } }
  };
}

function block(id: string, type: string, plainText: string, hasChildren = false) {
  return {
    hasChildren,
    id,
    object: "block" as const,
    parent: { id: PAGE_ID, type: "page" as const },
    plainText,
    type
  };
}

function blockList(items = [block("block_1", "paragraph", "Hello world")]) {
  return {
    data: {
      items,
      pagination: { hasMore: false, nextCursor: null, pageSize: 100, totalFetched: items.length }
    },
    raw: [{ has_more: false, results: items.map((item) => ({ id: item.id, type: item.type })) }]
  };
}

function createClient(overrides: Partial<NotionDomainClient> = {}) {
  return {
    listBlockChildren: vi.fn(async () => blockList()),
    retrievePage: vi.fn(async (id: string) => pageResult(id)),
    search: vi.fn(async () => ({
      data: {
        items: [pageRef()],
        pagination: { hasMore: false, nextCursor: null, pageSize: 100, totalFetched: 1 }
      },
      raw: [{ results: [{ id: PAGE_ID }] }]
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

describe("page get", () => {
  it("resolves page refs and prints normalized JSON", async () => {
    const client = createClient();
    const { io } = await runCli(["--json", "page", "get", "Task A"], client);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(client.search).toHaveBeenCalledWith({ query: "Task A", type: "page" });
    expect(client.retrievePage).toHaveBeenCalledWith(PAGE_ID);
    expect(payload).toMatchObject({ data: { page: { id: PAGE_ID, title: "Task A" }, properties: { Name: { type: "title" } } }, ok: true });
  });

  it("prints raw page payload when requested", async () => {
    const { io } = await runCli(["--raw", "page", "get", PAGE_ID]);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(payload).toMatchObject({ data: { page: { id: PAGE_ID }, raw: { id: PAGE_ID, object: "page" } }, ok: true });
  });

  it("reports ambiguous title resolution errors", async () => {
    const client = createClient({
      search: vi.fn(async () => ({
        data: {
          items: [pageRef(PAGE_ID, "Task A"), pageRef(CHILD_ID, "Task A")],
          pagination: { hasMore: false, nextCursor: null, pageSize: 100, totalFetched: 2 }
        },
        raw: []
      }))
    });
    const { exitCode, io } = await runCli(["--json", "page", "get", "Task A"], client);
    const payload = JSON.parse(lastWrite(io.stderr.write));

    expect(exitCode).toBe(3);
    expect(payload).toMatchObject({ error: { code: "ambiguous_page_ref" }, ok: false });
  });
});

describe("page read", () => {
  it("renders common blocks and shallow child blocks in human output", async () => {
    const client = createClient({
      listBlockChildren: vi.fn(async ({ blockId }: { blockId: string }) => {
        if (blockId === "parent_block") {
          return blockList([block("child_block", "to_do", "Nested task")]);
        }

        return blockList([
          block("heading", "heading_2", "Plan"),
          block("paragraph", "paragraph", "Hello world"),
          block("bullet", "bulleted_list_item", "First item"),
          block("parent_block", "quote", "Important", true)
        ]);
      })
    });
    const { io } = await runCli(["page", "read", PAGE_ID], client);
    const output = lastWrite(io.stdout.write);

    expect(output).toContain("# Task A");
    expect(output).toContain("## Plan");
    expect(output).toContain("Hello world");
    expect(output).toContain("- First item");
    expect(output).toContain("> Important");
    expect(output).toContain("  - [ ] Nested task");
  });

  it("uses unsupported block placeholders", async () => {
    const client = createClient({ listBlockChildren: vi.fn(async () => blockList([block("weird", "synced_block", "Copied")])) });
    const { io } = await runCli(["page", "read", PAGE_ID], client);

    expect(lastWrite(io.stdout.write)).toContain("[Unsupported synced_block: Copied]");
  });

  it("includes paginated normalized blocks in JSON output", async () => {
    const client = createClient({
      listBlockChildren: vi.fn(async () => ({
        data: {
          items: [block("a", "paragraph", "A"), block("b", "paragraph", "B")],
          pagination: { hasMore: true, nextCursor: "next", pageSize: 2, totalFetched: 2 }
        },
        raw: [{ results: [{ id: "a" }] }, { results: [{ id: "b" }] }]
      }))
    });
    const { io } = await runCli(["--json", "page", "read", PAGE_ID], client);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(payload.data.blocks).toHaveLength(2);
    expect(payload.data.pagination).toEqual({ hasMore: true, nextCursor: "next", pageSize: 2, totalFetched: 2 });
    expect(payload.data.markdown).toContain("A\nB");
  });

  it("prints raw page and block payloads when requested", async () => {
    const { io } = await runCli(["--raw", "page", "read", PAGE_ID]);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(payload).toMatchObject({ data: { page: { id: PAGE_ID }, raw: { page: { id: PAGE_ID }, blocks: [{ has_more: false }] } }, ok: true });
  });

  it("emits debug context for page reads", async () => {
    const { io } = await runCli(["--debug", "page", "read", PAGE_ID]);
    const debug = io.stderr.write.mock.calls.map((call) => call[0]).join("\n");

    expect(debug).toContain("starting page read");
    expect(debug).toContain("completed page read");
    expect(debug).toContain("notion.blocks.children.list");
  });

  it("normalizes API errors", async () => {
    const client = createClient({ retrievePage: vi.fn(async () => { throw new CliErrorImpl("not_found", "No page"); }) });
    const { exitCode, io } = await runCli(["--json", "page", "read", PAGE_ID], client);
    const payload = JSON.parse(lastWrite(io.stderr.write));

    expect(exitCode).toBe(3);
    expect(payload).toMatchObject({ error: { code: "not_found" }, ok: false });
  });
});
