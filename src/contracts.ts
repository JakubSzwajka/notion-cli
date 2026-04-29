import { z } from "zod";

import { cliErrorSchema } from "./errors.js";

export const cliSuccessEnvelopeSchema = z.object({
  data: z.record(z.string(), z.unknown()),
  ok: z.literal(true)
});

export const cliErrorEnvelopeSchema = z.object({
  error: cliErrorSchema,
  ok: z.literal(false)
});

export const cliEnvelopeSchema = z.discriminatedUnion("ok", [
  cliSuccessEnvelopeSchema,
  cliErrorEnvelopeSchema
]);

export type CliEnvelope = z.infer<typeof cliEnvelopeSchema>;
export type CliErrorEnvelope = z.infer<typeof cliErrorEnvelopeSchema>;
export type CliSuccessEnvelope = z.infer<typeof cliSuccessEnvelopeSchema>;

export const notionParentSchema = z.object({
  id: z.string().nullable(),
  type: z.enum(["database", "page", "workspace", "block", "unknown"])
});

export type NotionParent = z.infer<typeof notionParentSchema>;

export const normalizedPageRefSchema = z.object({
  archived: z.boolean().optional(),
  id: z.string(),
  object: z.literal("page"),
  parent: notionParentSchema,
  title: z.string(),
  url: z.string().url().nullable()
});

export type NormalizedPageRef = z.infer<typeof normalizedPageRefSchema>;

export const normalizedDatabaseRefSchema = z.object({
  archived: z.boolean().optional(),
  id: z.string(),
  object: z.literal("database"),
  parent: notionParentSchema,
  title: z.string(),
  url: z.string().url().nullable()
});

export type NormalizedDatabaseRef = z.infer<typeof normalizedDatabaseRefSchema>;

export const normalizedUserSchema = z.object({
  avatarUrl: z.string().url().nullable(),
  id: z.string(),
  name: z.string().nullable(),
  object: z.literal("user"),
  type: z.enum(["person", "bot", "unknown"])
});

export type NormalizedUser = z.infer<typeof normalizedUserSchema>;

export const normalizedPaginationSchema = z.object({
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
  pageSize: z.number().int().positive(),
  totalFetched: z.number().int().nonnegative()
});

export type NormalizedPagination = z.infer<typeof normalizedPaginationSchema>;

export const normalizedPropertySchema = z.object({
  id: z.string(),
  name: z.string(),
  options: z.array(z.record(z.string(), z.unknown())).optional(),
  raw: z.record(z.string(), z.unknown()).optional(),
  type: z.string()
});

export type NormalizedProperty = z.infer<typeof normalizedPropertySchema>;

export const normalizedDatabaseSchema = z.object({
  database: normalizedDatabaseRefSchema,
  properties: z.array(normalizedPropertySchema)
});

export type NormalizedDatabase = z.infer<typeof normalizedDatabaseSchema>;

export const normalizedPageSchema = z.object({
  page: normalizedPageRefSchema,
  properties: z.record(z.string(), z.unknown())
});

export type NormalizedPage = z.infer<typeof normalizedPageSchema>;

export const normalizedBlockSchema = z.object({
  archived: z.boolean().optional(),
  hasChildren: z.boolean(),
  id: z.string(),
  object: z.literal("block"),
  parent: notionParentSchema,
  plainText: z.string(),
  type: z.string()
});

export type NormalizedBlock = z.infer<typeof normalizedBlockSchema>;

export const normalizedCommentSchema = z.object({
  createdTime: z.string().nullable(),
  discussionId: z.string().nullable(),
  id: z.string(),
  object: z.literal("comment"),
  parent: notionParentSchema,
  richText: z.array(z.record(z.string(), z.unknown())),
  text: z.string()
});

export type NormalizedComment = z.infer<typeof normalizedCommentSchema>;

export const debugEntrySchema = z.object({
  context: z.record(z.string(), z.unknown()).default({}),
  message: z.string(),
  namespace: z.string(),
  timestamp: z.string().datetime()
});

export const rawOutputSchema = z.object({
  raw: z.unknown()
});
