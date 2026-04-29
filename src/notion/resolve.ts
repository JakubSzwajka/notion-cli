import type { NormalizedDatabaseRef, NormalizedPageRef } from "../contracts.js";
import { CliErrorImpl } from "../errors.js";
import type { NotionDomainClient } from "./client.js";

export type NotionResolvableType = "database" | "page";

type SearchCapableNotionClient = Pick<NotionDomainClient, "retrieveDatabase" | "retrievePage" | "search">;

export type ResolvedPageRef = {
  id: string;
  ref: NormalizedPageRef;
};

export type ResolvedDatabaseRef = {
  id: string;
  ref: NormalizedDatabaseRef;
};

const HYPHENATED_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HYPHENLESS_UUID_RE = /^[0-9a-f]{32}$/i;
const UUID_IN_TEXT_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{32}/gi;

export function normalizeNotionId(value: string): string | null {
  const trimmed = value.trim();

  if (HYPHENATED_UUID_RE.test(trimmed)) {
    return trimmed.toLowerCase();
  }

  if (HYPHENLESS_UUID_RE.test(trimmed)) {
    const lower = trimmed.toLowerCase();
    return `${lower.slice(0, 8)}-${lower.slice(8, 12)}-${lower.slice(12, 16)}-${lower.slice(16, 20)}-${lower.slice(20)}`;
  }

  return null;
}

export function parseNotionUrlId(value: string): string | null {
  const trimmed = value.trim();

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  if (!url.hostname.toLowerCase().includes("notion.")) {
    return null;
  }

  const matches = [...decodeURIComponent(url.pathname).matchAll(UUID_IN_TEXT_RE)].map((match) => match[0]);
  const lastMatch = matches.at(-1);
  return lastMatch ? normalizeNotionId(lastMatch) : null;
}

export function parseNotionRefId(value: string): string | null {
  return parseNotionUrlId(value) ?? normalizeNotionId(value);
}

export async function resolvePageRef(client: SearchCapableNotionClient, value: string): Promise<ResolvedPageRef> {
  const ref = value.trim();
  const id = parseNotionRefId(ref);

  if (id) {
    try {
      const result = await client.retrievePage(id);
      return { id: result.data.page.id, ref: result.data.page };
    } catch (error) {
      throw notFoundFromError(error, "page", ref, id);
    }
  }

  const result = await client.search({ query: ref, type: "page" });
  const match = chooseSingleMatch(result.data.items.filter((item): item is NormalizedPageRef => item.object === "page"), ref, "page");
  return { id: match.id, ref: match };
}

export async function resolveDatabaseRef(client: SearchCapableNotionClient, value: string): Promise<ResolvedDatabaseRef> {
  const ref = value.trim();
  const id = parseNotionRefId(ref);

  if (id) {
    try {
      const result = await client.retrieveDatabase(id);
      return { id: result.data.database.id, ref: result.data.database };
    } catch (error) {
      throw notFoundFromError(error, "database", ref, id);
    }
  }

  const result = await client.search({ query: ref, type: "database" });
  const match = chooseSingleMatch(
    result.data.items.filter((item): item is NormalizedDatabaseRef => item.object === "database"),
    ref,
    "database"
  );
  return { id: match.id, ref: match };
}

function chooseSingleMatch<T extends NormalizedDatabaseRef | NormalizedPageRef>(items: T[], ref: string, type: NotionResolvableType): T {
  const matches = items.filter((item) => titleContainsRef(item.title, ref));

  if (matches.length === 0) {
    throw new CliErrorImpl("not_found", `No ${type} matched '${ref}'.`, { ref, type });
  }

  const exactMatches = matches.filter((item) => titlesEqual(item.title, ref));
  if (exactMatches.length === 1) {
    return exactMatches[0]!;
  }

  if (exactMatches.length > 1) {
    throw ambiguousRef(type, ref, exactMatches, "exact");
  }

  if (matches.length === 1) {
    return matches[0]!;
  }

  throw ambiguousRef(type, ref, matches, "partial");
}

function ambiguousRef(type: NotionResolvableType, ref: string, matches: Array<NormalizedDatabaseRef | NormalizedPageRef>, matchType: "exact" | "partial"): CliErrorImpl {
  const code = type === "page" ? "ambiguous_page_ref" : "ambiguous_database_ref";
  const label = type === "page" ? "pages" : "databases";
  return new CliErrorImpl(code, `Multiple ${label} matched '${ref}'.`, {
    matchType,
    matches: matches.map((match) => ({ id: match.id, title: match.title, url: match.url })),
    ref,
    type
  });
}

function canonicalTitle(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function notFoundFromError(error: unknown, type: NotionResolvableType, ref: string, id: string): CliErrorImpl {
  if (error instanceof CliErrorImpl && error.code !== "not_found") {
    return error;
  }

  return new CliErrorImpl("not_found", `No ${type} found for '${ref}'.`, { id, ref, type });
}

function titleContainsRef(title: string, ref: string): boolean {
  return canonicalTitle(title).includes(canonicalTitle(ref));
}

function titlesEqual(title: string, ref: string): boolean {
  return canonicalTitle(title) === canonicalTitle(ref);
}
