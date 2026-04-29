import type { ApiPolicy } from "../api-policy.js";

export type NotionRawObject = Record<string, unknown>;

export type NotionDomainResult<T> = {
  data: T;
  raw: unknown;
};

export type NotionListResult<T> = NotionDomainResult<{
  items: T[];
  pagination: {
    hasMore: boolean;
    nextCursor: string | null;
    pageSize: number;
    totalFetched: number;
  };
}>;

export type NotionSearchFilter = {
  query?: string;
  type?: "database" | "page";
};

export type NotionQueryDatabaseRequest = {
  databaseId: string;
  filter?: NotionRawObject;
  pageSize?: number;
  sorts?: NotionRawObject[];
  startCursor?: string;
};

export type NotionListBlockChildrenRequest = {
  blockId: string;
  pageSize?: number;
  startCursor?: string;
};

export type NotionListCommentsRequest = {
  blockId: string;
  pageSize?: number;
  startCursor?: string;
};

export type NotionCreateCommentRequest = {
  parent: { page_id: string } | { block_id: string };
  richText: Array<Record<string, unknown>>;
};

export type NotionSdkLike = {
  blocks: {
    children: {
      list(args: Record<string, unknown>): Promise<unknown>;
    };
  };
  comments: {
    create(args: Record<string, unknown>): Promise<unknown>;
    list(args: Record<string, unknown>): Promise<unknown>;
  };
  databases: {
    query(args: Record<string, unknown>): Promise<unknown>;
    retrieve(args: Record<string, unknown>): Promise<unknown>;
  };
  pages: {
    retrieve(args: Record<string, unknown>): Promise<unknown>;
  };
  search(args: Record<string, unknown>): Promise<unknown>;
  users: {
    list(args: Record<string, unknown>): Promise<unknown>;
    me(args?: Record<string, unknown>): Promise<unknown>;
  };
};

export type NotionClientOptions = {
  client: NotionSdkLike;
  policy?: ApiPolicy;
};
