import { setTimeout as delay } from "node:timers/promises";

import { apiPolicy, type ApiPolicy } from "../api-policy.js";
import { normalizeNotionError } from "./errors.js";

type PaginatedResponse = {
  has_more?: boolean;
  next_cursor?: string | null;
  results?: unknown[];
};

export type PaginateOptions = {
  pageSize?: number;
  policy?: ApiPolicy;
  startCursor?: string;
};

export function boundedPageSize(pageSize: number | undefined, policy: ApiPolicy = apiPolicy): number {
  const requested = pageSize ?? policy.pagination.defaultPageSize;
  return Math.min(Math.max(1, requested), policy.pagination.maxPageSize);
}

export async function callWithRetry<T>(operation: () => Promise<T>, policy: ApiPolicy = apiPolicy): Promise<T> {
  let attempt = 0;

  while (true) {
    try {
      return await operation();
    } catch (error) {
      const normalized = normalizeNotionError(error);
      const status = typeof normalized.details.status === "number" ? normalized.details.status : undefined;
      const retryable = status ? policy.retry.retryableStatusCodes.includes(status) : normalized.code === "notion_unavailable";

      if (!retryable || attempt >= policy.retry.maxRetries) {
        throw normalized;
      }

      await delay(Math.min(policy.retry.baseDelayMs * 2 ** attempt, policy.retry.maxDelayMs));
      attempt += 1;
    }
  }
}

export async function collectPaginated(
  listPage: (args: { page_size: number; start_cursor?: string }) => Promise<unknown>,
  options: PaginateOptions = {}
): Promise<{ items: unknown[]; pagination: { hasMore: boolean; nextCursor: string | null; pageSize: number; totalFetched: number }; raw: unknown[] }> {
  const policy = options.policy ?? apiPolicy;
  const pageSize = boundedPageSize(options.pageSize, policy);
  const rawPages: unknown[] = [];
  const items: unknown[] = [];
  let cursor = options.startCursor;
  let hasMore = false;
  let nextCursor: string | null = null;

  for (let page = 0; page < policy.pagination.maxPages; page += 1) {
    const raw = await callWithRetry(() => listPage({ page_size: pageSize, ...(cursor ? { start_cursor: cursor } : {}) }), policy);
    const response = raw as PaginatedResponse;

    rawPages.push(raw);
    items.push(...(Array.isArray(response.results) ? response.results : []));
    hasMore = Boolean(response.has_more);
    nextCursor = response.next_cursor ?? null;

    if (!hasMore || !nextCursor) {
      return {
        items,
        pagination: { hasMore, nextCursor, pageSize, totalFetched: items.length },
        raw: rawPages
      };
    }

    cursor = nextCursor;
  }

  return {
    items,
    pagination: { hasMore: true, nextCursor, pageSize, totalFetched: items.length },
    raw: rawPages
  };
}
