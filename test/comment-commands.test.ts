import { describe, expect, it, vi } from "vitest";

import { run } from "../src/cli.js";
import type { NotionDomainClient } from "../src/notion/index.js";

const PAGE_ID = "11111111-1111-1111-1111-111111111111";
const COMMENT_ID = "33333333-3333-3333-3333-333333333333";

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
      properties: { Name: { id: "title", title: [{ plain_text: title }], type: "title" } }
    },
    raw: { id, object: "page" }
  };
}

function comment(id = COMMENT_ID, text = "Looks good") {
  return {
    createdTime: "2026-04-29T18:30:00.000Z",
    discussionId: "discussion_1",
    id,
    object: "comment" as const,
    parent: { id: PAGE_ID, type: "page" as const },
    richText: [{ plain_text: text, text: { content: text }, type: "text" }],
    text
  };
}

function commentList(items = [comment()]) {
  return {
    data: {
      items,
      pagination: { hasMore: false, nextCursor: null, pageSize: 100, totalFetched: items.length }
    },
    raw: [{ has_more: false, results: items.map((item) => ({ id: item.id, object: "comment" })) }]
  };
}

function createClient(overrides: Partial<NotionDomainClient> = {}) {
  return {
    createComment: vi.fn(async () => ({ data: comment(), raw: { id: COMMENT_ID, object: "comment" } })),
    listComments: vi.fn(async () => commentList()),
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

describe("comment list", () => {
  it("resolves page refs and lists normalized comments", async () => {
    const client = createClient();
    const { io } = await runCli(["--json", "comment", "list", "Task A"], client);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(client.search).toHaveBeenCalledWith({ query: "Task A", type: "page" });
    expect(client.listComments).toHaveBeenCalledWith({ blockId: PAGE_ID });
    expect(payload).toMatchObject({
      data: { comments: [{ id: COMMENT_ID, text: "Looks good" }], pagination: { totalFetched: 1 }, resolved: { id: PAGE_ID } },
      ok: true
    });
  });

  it("prints raw comment list payload when requested", async () => {
    const { io } = await runCli(["--raw", "comment", "list", PAGE_ID]);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(payload).toMatchObject({ data: { comments: [{ id: COMMENT_ID }], raw: [{ has_more: false }] }, ok: true });
  });

  it("prints a human list", async () => {
    const { io } = await runCli(["comment", "list", PAGE_ID]);

    expect(lastWrite(io.stdout.write)).toContain(`- ${COMMENT_ID} — Looks good`);
  });

  it("emits debug context", async () => {
    const { io } = await runCli(["--debug", "comment", "list", PAGE_ID]);
    const debug = io.stderr.write.mock.calls.map((call) => call[0]).join("\n");

    expect(debug).toContain("starting comment list");
    expect(debug).toContain("completed comment list");
    expect(debug).toContain("notion.comments.list");
  });
});

describe("comment create", () => {
  it("resolves page refs and sends Notion rich_text payload", async () => {
    const client = createClient();
    const { io } = await runCli(["--json", "comment", "create", "Task A", "--text", "Ship it"], client);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(client.search).toHaveBeenCalledWith({ query: "Task A", type: "page" });
    expect(client.createComment).toHaveBeenCalledWith({
      parent: { page_id: PAGE_ID },
      richText: [{ text: { content: "Ship it" }, type: "text" }]
    });
    expect(payload).toMatchObject({ data: { comment: { id: COMMENT_ID }, resolved: { id: PAGE_ID } }, ok: true });
  });

  it("prints raw created comment payload when requested", async () => {
    const { io } = await runCli(["--raw", "comment", "create", PAGE_ID, "--text", "Ship it"]);
    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(payload).toMatchObject({ data: { comment: { id: COMMENT_ID }, raw: { id: COMMENT_ID, object: "comment" } }, ok: true });
  });

  it("emits debug context", async () => {
    const { io } = await runCli(["--debug", "comment", "create", PAGE_ID, "--text", "Ship it"]);
    const debug = io.stderr.write.mock.calls.map((call) => call[0]).join("\n");

    expect(debug).toContain("starting comment create");
    expect(debug).toContain("completed comment create");
    expect(debug).toContain("notion.comments.create");
  });
});

describe("comment resolve", () => {
  it("documents unsupported direct comment resolution instead of faking it", async () => {
    const client = createClient();
    const { createNotionClient, exitCode, io } = await runCli(["--json", "comment", "resolve", COMMENT_ID], client);
    const payload = JSON.parse(lastWrite(io.stderr.write));

    expect(createNotionClient).not.toHaveBeenCalled();
    expect(exitCode).toBe(8);
    expect(payload).toMatchObject({
      error: {
        code: "unsupported_operation",
        details: {
          documentation: "https://developers.notion.com/reference/comment-object",
          supportedAlternatives: ["comment list <page-id|url>"]
        }
      },
      ok: false
    });
  });
});
