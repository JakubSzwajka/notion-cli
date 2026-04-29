import { describe, expect, it, vi } from "vitest";

import type { NormalizedDatabaseRef, NormalizedPageRef } from "../src/contracts.js";
import { normalizeUnknownError } from "../src/errors.js";
import {
  normalizeNotionId,
  parseNotionRefId,
  parseNotionUrlId,
  resolveDatabaseRef,
  resolvePageRef
} from "../src/notion/index.js";
import { createErrorEnvelope } from "../src/output.js";

const pageId = "11111111-2222-3333-4444-555555555555";
const databaseId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

type FakeDomainClient = Parameters<typeof resolvePageRef>[0];

function pageRef(id: string, title: string): NormalizedPageRef {
  return {
    archived: false,
    id,
    object: "page",
    parent: { id: "parent-db", type: "database" },
    title,
    url: `https://www.notion.so/${id.replaceAll("-", "")}`
  };
}

function databaseRef(id: string, title: string): NormalizedDatabaseRef {
  return {
    archived: false,
    id,
    object: "database",
    parent: { id: "parent-page", type: "page" },
    title,
    url: `https://www.notion.so/${id.replaceAll("-", "")}`
  };
}

function createFakeClient(searchItems: Array<NormalizedDatabaseRef | NormalizedPageRef> = []): FakeDomainClient {
  return {
    retrieveDatabase: vi.fn(async (id: string) => ({
      data: { database: databaseRef(id, "Projects"), properties: [] },
      raw: { id }
    })),
    retrievePage: vi.fn(async (id: string) => ({
      data: { page: pageRef(id, "Task A"), properties: {} },
      raw: { id }
    })),
    search: vi.fn(async () => ({
      data: {
        items: searchItems,
        pagination: { hasMore: false, nextCursor: null, pageSize: 100, totalFetched: searchItems.length }
      },
      raw: []
    }))
  };
}

describe("Notion reference parsing", () => {
  it("normalizes hyphenated and hyphenless UUID-ish IDs", () => {
    expect(normalizeNotionId("11111111222233334444555555555555")).toBe(pageId);
    expect(normalizeNotionId("11111111-2222-3333-4444-555555555555")).toBe(pageId);
    expect(normalizeNotionId("not an id")).toBeNull();
  });

  it("extracts IDs from common Notion URLs", () => {
    expect(parseNotionUrlId("https://www.notion.so/acme/Task-A-11111111222233334444555555555555?pvs=4")).toBe(pageId);
    expect(parseNotionUrlId("https://www.notion.so/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee?v=99999999999999999999999999999999")).toBe(databaseId);
    expect(parseNotionRefId("https://example.com/11111111222233334444555555555555")).toBeNull();
  });
});

describe("resolvePageRef", () => {
  it("resolves UUID refs through page retrieval", async () => {
    const client = createFakeClient();
    const result = await resolvePageRef(client, "11111111222233334444555555555555");

    expect(result).toMatchObject({ id: pageId, ref: { id: pageId, object: "page", title: "Task A" } });
    expect(client.retrievePage).toHaveBeenCalledWith(pageId);
    expect(client.search).not.toHaveBeenCalled();
  });

  it("resolves Notion URL refs through page retrieval", async () => {
    const client = createFakeClient();
    const result = await resolvePageRef(client, "https://www.notion.so/Task-A-11111111222233334444555555555555");

    expect(result.id).toBe(pageId);
    expect(client.retrievePage).toHaveBeenCalledWith(pageId);
  });

  it("prefers one exact title match over multiple partials", async () => {
    const client = createFakeClient([pageRef("page-1", "Tasks archive"), pageRef("page-2", "Tasks")]);

    await expect(resolvePageRef(client, "Tasks")).resolves.toMatchObject({ id: "page-2" });
    expect(client.search).toHaveBeenCalledWith({ query: "Tasks", type: "page" });
  });

  it("resolves a single partial title match", async () => {
    const client = createFakeClient([pageRef("page-1", "Sprint Tasks")]);

    await expect(resolvePageRef(client, "Tasks")).resolves.toMatchObject({ id: "page-1" });
  });

  it("throws ambiguous_page_ref for ambiguous exact matches", async () => {
    const client = createFakeClient([pageRef("page-1", "Tasks"), pageRef("page-2", "Tasks")]);

    await expect(resolvePageRef(client, "Tasks")).rejects.toMatchObject({
      code: "ambiguous_page_ref",
      details: { matchType: "exact", ref: "Tasks", type: "page" }
    });
  });

  it("throws ambiguous_page_ref for multiple partial matches", async () => {
    const client = createFakeClient([pageRef("page-1", "Sprint Tasks"), pageRef("page-2", "Team Tasks")]);

    await expect(resolvePageRef(client, "Tasks")).rejects.toMatchObject({
      code: "ambiguous_page_ref",
      details: { matchType: "partial", ref: "Tasks", type: "page" }
    });
  });

  it("throws not_found for missing title matches", async () => {
    const client = createFakeClient([]);

    await expect(resolvePageRef(client, "Missing")).rejects.toMatchObject({ code: "not_found", details: { ref: "Missing", type: "page" } });
  });

  it("creates stable JSON error envelopes for resolver errors", async () => {
    const client = createFakeClient([pageRef("page-1", "Sprint Tasks"), pageRef("page-2", "Team Tasks")]);

    try {
      await resolvePageRef(client, "Tasks");
      throw new Error("Expected resolver to fail");
    } catch (error) {
      expect(createErrorEnvelope(normalizeUnknownError(error))).toMatchObject({
        error: {
          code: "ambiguous_page_ref",
          details: { ref: "Tasks", type: "page" },
          message: "Multiple pages matched 'Tasks'."
        },
        ok: false
      });
    }
  });
});

describe("resolveDatabaseRef", () => {
  it("resolves UUID refs through database retrieval", async () => {
    const client = createFakeClient();
    const result = await resolveDatabaseRef(client, "aaaaaaaabbbbccccddddeeeeeeeeeeee");

    expect(result).toMatchObject({ id: databaseId, ref: { id: databaseId, object: "database", title: "Projects" } });
    expect(client.retrieveDatabase).toHaveBeenCalledWith(databaseId);
    expect(client.search).not.toHaveBeenCalled();
  });

  it("resolves exact database name matches", async () => {
    const client = createFakeClient([databaseRef("db-1", "Projects"), databaseRef("db-2", "Project archive")]);

    await expect(resolveDatabaseRef(client, "Projects")).resolves.toMatchObject({ id: "db-1" });
    expect(client.search).toHaveBeenCalledWith({ query: "Projects", type: "database" });
  });

  it("throws ambiguous_database_ref for multiple database matches", async () => {
    const client = createFakeClient([databaseRef("db-1", "Project Tasks"), databaseRef("db-2", "Team Tasks")]);

    await expect(resolveDatabaseRef(client, "Tasks")).rejects.toMatchObject({
      code: "ambiguous_database_ref",
      details: { matchType: "partial", ref: "Tasks", type: "database" }
    });
  });

  it("throws not_found for missing database matches", async () => {
    const client = createFakeClient([]);

    await expect(resolveDatabaseRef(client, "Missing")).rejects.toMatchObject({ code: "not_found", details: { ref: "Missing", type: "database" } });
  });
});
