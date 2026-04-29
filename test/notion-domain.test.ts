import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiPolicy } from "../src/api-policy.js";
import { NotionDomainClient, createNotionSdkClient } from "../src/notion/index.js";
import type { NotionSdkLike } from "../src/notion/types.js";

const policy = {
  ...apiPolicy,
  pagination: { defaultPageSize: 2, maxPages: 3, maxPageSize: 2 },
  retry: { ...apiPolicy.retry, baseDelayMs: 1, maxDelayMs: 1, maxRetries: 1 }
};

function pageFixture(id: string, title: string) {
  return {
    archived: false,
    id,
    object: "page",
    parent: { database_id: "db_1", type: "database_id" },
    properties: {
      Name: {
        id: "title",
        title: [{ plain_text: title, text: { content: title }, type: "text" }],
        type: "title"
      }
    },
    url: `https://www.notion.so/${id}`
  };
}

function databaseFixture() {
  return {
    archived: false,
    id: "db_1",
    object: "database",
    parent: { page_id: "parent_page", type: "page_id" },
    properties: {
      Name: { id: "title", title: {}, type: "title" },
      Status: { id: "status", status: { options: [{ color: "green", id: "open", name: "Open" }] }, type: "status" }
    },
    title: [{ plain_text: "Projects", text: { content: "Projects" }, type: "text" }],
    url: "https://www.notion.so/db_1"
  };
}

function createFakeSdk(): NotionSdkLike {
  return {
    blocks: {
      children: {
        list: vi.fn(async () => ({
          has_more: false,
          next_cursor: null,
          results: [
            {
              archived: false,
              has_children: false,
              id: "block_1",
              object: "block",
              paragraph: { rich_text: [{ plain_text: "Hello block" }] },
              parent: { page_id: "page_1", type: "page_id" },
              type: "paragraph"
            }
          ]
        }))
      }
    },
    comments: {
      create: vi.fn(async () => ({
        created_time: "2026-04-29T18:00:00.000Z",
        discussion_id: "discussion_1",
        id: "comment_2",
        object: "comment",
        parent: { page_id: "page_1", type: "page_id" },
        rich_text: [{ plain_text: "Created" }]
      })),
      list: vi.fn(async () => ({
        has_more: false,
        next_cursor: null,
        results: [
          {
            created_time: "2026-04-29T18:00:00.000Z",
            discussion_id: "discussion_1",
            id: "comment_1",
            object: "comment",
            parent: { page_id: "page_1", type: "page_id" },
            rich_text: [{ plain_text: "Looks good" }]
          }
        ]
      }))
    },
    databases: {
      query: vi.fn(async () => ({ has_more: false, next_cursor: null, results: [pageFixture("page_1", "Task A")] })),
      retrieve: vi.fn(async () => databaseFixture())
    },
    pages: {
      retrieve: vi.fn(async () => pageFixture("page_1", "Task A"))
    },
    search: vi.fn(async () => ({
      has_more: false,
      next_cursor: null,
      results: [pageFixture("page_1", "Task A"), databaseFixture()]
    })),
    users: {
      list: vi.fn(async ({ start_cursor: startCursor }) => {
        if (startCursor === "next") {
          return { has_more: false, next_cursor: null, results: [{ avatar_url: null, id: "user_2", name: "Bob", object: "user", type: "person" }] };
        }

        return { has_more: true, next_cursor: "next", results: [{ avatar_url: null, id: "user_1", name: "Bot", object: "user", type: "bot" }] };
      }),
      me: vi.fn(async () => ({ avatar_url: null, id: "user_1", name: "Bot", object: "user", type: "bot" }))
    }
  };
}

describe("Notion domain client", () => {
  let sdk: NotionSdkLike;
  let client: NotionDomainClient;

  beforeEach(() => {
    sdk = createFakeSdk();
    client = new NotionDomainClient({ client: sdk, policy });
  });

  it("normalizes current user and keeps raw available", async () => {
    const result = await client.getCurrentUser();

    expect(result.data).toEqual({ avatarUrl: null, id: "user_1", name: "Bot", object: "user", type: "bot" });
    expect(result.raw).toMatchObject({ id: "user_1", type: "bot" });
  });

  it("paginates user list into a stable normalized shape", async () => {
    const result = await client.listUsers();

    expect(result.data).toEqual({
      items: [
        { avatarUrl: null, id: "user_1", name: "Bot", object: "user", type: "bot" },
        { avatarUrl: null, id: "user_2", name: "Bob", object: "user", type: "person" }
      ],
      pagination: { hasMore: false, nextCursor: null, pageSize: 2, totalFetched: 2 }
    });
    expect(result.raw).toHaveLength(2);
    expect(sdk.users.list).toHaveBeenLastCalledWith({ page_size: 2, start_cursor: "next" });
  });

  it("normalizes search refs for pages and databases", async () => {
    const result = await client.search({ query: "Task", type: "page" });

    expect(result.data.items).toEqual([
      { archived: false, id: "page_1", object: "page", parent: { id: "db_1", type: "database" }, title: "Task A", url: "https://www.notion.so/page_1" },
      { archived: false, id: "db_1", object: "database", parent: { id: "parent_page", type: "page" }, title: "Projects", url: "https://www.notion.so/db_1" }
    ]);
    expect(sdk.search).toHaveBeenCalledWith({ filter: { property: "object", value: "page" }, page_size: 2, query: "Task" });
  });

  it("normalizes database retrieve and query", async () => {
    await expect(client.retrieveDatabase("db_1")).resolves.toMatchObject({
      data: { database: { id: "db_1", title: "Projects" }, properties: [{ name: "Name", type: "title" }, { name: "Status", type: "status" }] }
    });

    await expect(client.queryDatabase({ databaseId: "db_1", filter: { property: "Status" } })).resolves.toMatchObject({
      data: { items: [{ id: "page_1", object: "page", title: "Task A" }] }
    });
  });

  it("normalizes page, block children, and comments", async () => {
    await expect(client.retrievePage("page_1")).resolves.toMatchObject({
      data: { page: { id: "page_1", object: "page", title: "Task A" } }
    });
    await expect(client.listBlockChildren({ blockId: "page_1" })).resolves.toMatchObject({
      data: { items: [{ id: "block_1", object: "block", plainText: "Hello block", type: "paragraph" }] }
    });
    await expect(client.listComments({ blockId: "page_1" })).resolves.toMatchObject({
      data: { items: [{ id: "comment_1", object: "comment", text: "Looks good" }] }
    });
    await expect(client.createComment({ parent: { page_id: "page_1" }, richText: [{ text: { content: "Created" }, type: "text" }] })).resolves.toMatchObject({
      data: { id: "comment_2", object: "comment", text: "Created" }
    });
  });

  it("normalizes retryable API errors", async () => {
    sdk.users.me = vi.fn(async () => {
      const error = new Error("temporary failure");
      Object.assign(error, { code: "service_unavailable", status: 503 });
      throw error;
    });

    await expect(client.getCurrentUser()).rejects.toMatchObject({ code: "notion_api_error" });
  });
});

describe("Notion SDK factory", () => {
  it("pins the Notion API version", () => {
    const sdk = createNotionSdkClient("secret_test_token") as unknown as { __notionCliApiVersion?: string };

    expect(sdk.__notionCliApiVersion).toBe("2022-06-28");
  });
});
