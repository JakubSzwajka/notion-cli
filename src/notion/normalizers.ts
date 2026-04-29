import {
  normalizedBlockSchema,
  normalizedCommentSchema,
  normalizedDatabaseRefSchema,
  normalizedDatabaseSchema,
  normalizedPageRefSchema,
  normalizedPageSchema,
  normalizedPropertySchema,
  normalizedUserSchema,
  type NormalizedBlock,
  type NormalizedComment,
  type NormalizedDatabase,
  type NormalizedDatabaseRef,
  type NormalizedPage,
  type NormalizedPageRef,
  type NormalizedUser
} from "../contracts.js";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function plainTextFromRichText(value: unknown): string {
  return asArray(value)
    .map((entry) => asString(asRecord(entry).plain_text) ?? "")
    .join("");
}

export function normalizeParent(value: unknown): { id: string | null; type: "block" | "database" | "page" | "unknown" | "workspace" } {
  const parent = asRecord(value);
  const type = asString(parent.type);

  if (type === "database_id") {
    return { id: asString(parent.database_id), type: "database" };
  }

  if (type === "page_id") {
    return { id: asString(parent.page_id), type: "page" };
  }

  if (type === "block_id") {
    return { id: asString(parent.block_id), type: "block" };
  }

  if (type === "workspace") {
    return { id: null, type: "workspace" };
  }

  return { id: null, type: "unknown" };
}

export function normalizeTitleFromProperties(properties: unknown): string {
  for (const property of Object.values(asRecord(properties))) {
    const record = asRecord(property);
    if (record.type === "title") {
      const title = plainTextFromRichText(record.title);
      if (title) {
        return title;
      }
    }
  }

  return "Untitled";
}

export function normalizeDatabaseTitle(title: unknown): string {
  const value = plainTextFromRichText(title);
  return value || "Untitled";
}

export function normalizeUser(raw: unknown): NormalizedUser {
  const user = asRecord(raw);
  const type = asString(user.type);

  return normalizedUserSchema.parse({
    avatarUrl: asString(user.avatar_url),
    id: asString(user.id) ?? "",
    name: asString(user.name),
    object: "user",
    type: type === "person" || type === "bot" ? type : "unknown"
  });
}

export function normalizePageRef(raw: unknown): NormalizedPageRef {
  const page = asRecord(raw);

  return normalizedPageRefSchema.parse({
    archived: asBoolean(page.archived),
    id: asString(page.id) ?? "",
    object: "page",
    parent: normalizeParent(page.parent),
    title: normalizeTitleFromProperties(page.properties),
    url: asString(page.url)
  });
}

export function normalizeDatabaseRef(raw: unknown): NormalizedDatabaseRef {
  const database = asRecord(raw);

  return normalizedDatabaseRefSchema.parse({
    archived: asBoolean(database.archived),
    id: asString(database.id) ?? "",
    object: "database",
    parent: normalizeParent(database.parent),
    title: normalizeDatabaseTitle(database.title),
    url: asString(database.url)
  });
}

export function normalizeSearchResult(raw: unknown): NormalizedDatabaseRef | NormalizedPageRef {
  const item = asRecord(raw);
  return item.object === "database" ? normalizeDatabaseRef(item) : normalizePageRef(item);
}

export function normalizeProperty(name: string, raw: unknown) {
  const property = asRecord(raw);
  const type = asString(property.type) ?? "unknown";
  const typedPayload = asRecord(property[type]);
  const options = Array.isArray(typedPayload.options) ? typedPayload.options.map((option) => asRecord(option)) : undefined;

  return normalizedPropertySchema.parse({
    id: asString(property.id) ?? name,
    name,
    options,
    raw: property,
    type
  });
}

export function normalizeDatabase(raw: unknown): NormalizedDatabase {
  const database = asRecord(raw);
  const properties = Object.entries(asRecord(database.properties)).map(([name, property]) => normalizeProperty(name, property));

  return normalizedDatabaseSchema.parse({
    database: normalizeDatabaseRef(database),
    properties
  });
}

export function normalizePage(raw: unknown): NormalizedPage {
  const page = asRecord(raw);

  return normalizedPageSchema.parse({
    page: normalizePageRef(page),
    properties: asRecord(page.properties)
  });
}

export function normalizeBlock(raw: unknown): NormalizedBlock {
  const block = asRecord(raw);
  const type = asString(block.type) ?? "unknown";

  return normalizedBlockSchema.parse({
    archived: asBoolean(block.archived),
    hasChildren: Boolean(block.has_children),
    id: asString(block.id) ?? "",
    object: "block",
    parent: normalizeParent(block.parent),
    plainText: plainTextFromBlock(block, type),
    type
  });
}

export function normalizeComment(raw: unknown): NormalizedComment {
  const comment = asRecord(raw);

  return normalizedCommentSchema.parse({
    createdTime: asString(comment.created_time),
    discussionId: asString(comment.discussion_id),
    id: asString(comment.id) ?? "",
    object: "comment",
    parent: normalizeParent(comment.parent),
    richText: asArray(comment.rich_text).map((entry) => asRecord(entry)),
    text: plainTextFromRichText(comment.rich_text)
  });
}

function plainTextFromBlock(block: Record<string, unknown>, type: string): string {
  const typed = asRecord(block[type]);
  if ("rich_text" in typed) {
    return plainTextFromRichText(typed.rich_text);
  }
  if ("caption" in typed) {
    return plainTextFromRichText(typed.caption);
  }
  return "";
}
