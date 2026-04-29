import { Client } from "@notionhq/client";

import { apiPolicy, NOTION_API_VERSION, type ApiPolicy } from "../api-policy.js";
import { requireAuthToken } from "../auth/token.js";
import {
  normalizeBlock,
  normalizeComment,
  normalizeDatabase,
  normalizePage,
  normalizePageRef,
  normalizeSearchResult,
  normalizeUser
} from "./normalizers.js";
import { callWithRetry, collectPaginated } from "./pagination.js";
import type {
  NotionClientOptions,
  NotionCreateCommentRequest,
  NotionListBlockChildrenRequest,
  NotionListCommentsRequest,
  NotionQueryDatabaseRequest,
  NotionSdkLike,
  NotionSearchFilter
} from "./types.js";

export class NotionDomainClient {
  private readonly client: NotionSdkLike;
  private readonly policy: ApiPolicy;

  constructor(options: NotionClientOptions) {
    this.client = options.client;
    this.policy = options.policy ?? apiPolicy;
  }

  async getCurrentUser() {
    const raw = await callWithRetry(() => this.client.users.me({}), this.policy);
    return { data: normalizeUser(raw), raw };
  }

  async listUsers(options: { pageSize?: number; startCursor?: string } = {}) {
    const collected = await collectPaginated(
      (args) => this.client.users.list(args),
      { pageSize: options.pageSize, policy: this.policy, startCursor: options.startCursor }
    );

    return {
      data: { items: collected.items.map(normalizeUser), pagination: collected.pagination },
      raw: collected.raw
    };
  }

  async search(filter: NotionSearchFilter = {}, options: { pageSize?: number; startCursor?: string } = {}) {
    const collected = await collectPaginated(
      (args) => this.client.search({
        ...args,
        ...(filter.query ? { query: filter.query } : {}),
        ...(filter.type ? { filter: { property: "object", value: filter.type } } : {})
      }),
      { pageSize: options.pageSize, policy: this.policy, startCursor: options.startCursor }
    );

    return {
      data: { items: collected.items.map(normalizeSearchResult), pagination: collected.pagination },
      raw: collected.raw
    };
  }

  async retrieveDatabase(databaseId: string) {
    const raw = await callWithRetry(() => this.client.databases.retrieve({ database_id: databaseId }), this.policy);
    return { data: normalizeDatabase(raw), raw };
  }

  async queryDatabase(request: NotionQueryDatabaseRequest) {
    const collected = await collectPaginated(
      (args) => this.client.databases.query({
        ...args,
        database_id: request.databaseId,
        ...(request.filter ? { filter: request.filter } : {}),
        ...(request.sorts ? { sorts: request.sorts } : {})
      }),
      { pageSize: request.pageSize, policy: this.policy, startCursor: request.startCursor }
    );

    return {
      data: { items: collected.items.map(normalizePageRef), pagination: collected.pagination },
      raw: collected.raw
    };
  }

  async retrievePage(pageId: string) {
    const raw = await callWithRetry(() => this.client.pages.retrieve({ page_id: pageId }), this.policy);
    return { data: normalizePage(raw), raw };
  }

  async listBlockChildren(request: NotionListBlockChildrenRequest) {
    const collected = await collectPaginated(
      (args) => this.client.blocks.children.list({ ...args, block_id: request.blockId }),
      { pageSize: request.pageSize, policy: this.policy, startCursor: request.startCursor }
    );

    return {
      data: { items: collected.items.map(normalizeBlock), pagination: collected.pagination },
      raw: collected.raw
    };
  }

  async listComments(request: NotionListCommentsRequest) {
    const collected = await collectPaginated(
      (args) => this.client.comments.list({ ...args, block_id: request.blockId }),
      { pageSize: request.pageSize, policy: this.policy, startCursor: request.startCursor }
    );

    return {
      data: { items: collected.items.map(normalizeComment), pagination: collected.pagination },
      raw: collected.raw
    };
  }

  async createComment(request: NotionCreateCommentRequest) {
    const raw = await callWithRetry(
      () => this.client.comments.create({ parent: request.parent, rich_text: request.richText }),
      this.policy
    );

    return { data: normalizeComment(raw), raw };
  }
}

export function createNotionSdkClient(auth: string): NotionSdkLike {
  const client = new Client({ auth, notionVersion: NOTION_API_VERSION }) as unknown as NotionSdkLike & { __notionCliApiVersion?: string };
  client.__notionCliApiVersion = NOTION_API_VERSION;
  return client;
}

export async function createAuthenticatedNotionClient(env: NodeJS.ProcessEnv = process.env): Promise<NotionDomainClient> {
  const token = await requireAuthToken(env);
  return new NotionDomainClient({ client: createNotionSdkClient(token), policy: apiPolicy });
}
