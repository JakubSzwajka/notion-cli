import { z } from "zod";

export const NOTION_API_VERSION = "2022-06-28";

export const apiPaginationPolicySchema = z.object({
  defaultPageSize: z.number().int().positive(),
  maxPages: z.number().int().positive(),
  maxPageSize: z.number().int().positive()
});

export const apiRetryPolicySchema = z.object({
  baseDelayMs: z.number().int().nonnegative(),
  maxDelayMs: z.number().int().positive(),
  maxRetries: z.number().int().nonnegative(),
  retryableStatusCodes: z.array(z.number().int().positive())
});

export const apiPolicySchema = z.object({
  notionApiVersion: z.literal(NOTION_API_VERSION),
  pagination: apiPaginationPolicySchema,
  retry: apiRetryPolicySchema
});

export type ApiPolicy = z.infer<typeof apiPolicySchema>;

export const apiPolicy: ApiPolicy = apiPolicySchema.parse({
  notionApiVersion: NOTION_API_VERSION,
  pagination: {
    defaultPageSize: 100,
    maxPages: 100,
    maxPageSize: 100
  },
  retry: {
    baseDelayMs: 500,
    maxDelayMs: 8_000,
    maxRetries: 3,
    retryableStatusCodes: [429, 500, 502, 503, 504]
  }
});
