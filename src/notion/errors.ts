import { APIErrorCode, ClientErrorCode, isNotionClientError } from "@notionhq/client";

import { CliErrorImpl } from "../errors.js";

export function normalizeNotionError(error: unknown): CliErrorImpl {
  if (isNotionClientError(error)) {
    const status = "status" in error && typeof error.status === "number" ? error.status : undefined;
    const code = "code" in error && typeof error.code === "string" ? error.code : undefined;
    const message = error.message || "Notion API request failed.";
    const details = { code, status };

    if (status === 429 || code === APIErrorCode.RateLimited) {
      return new CliErrorImpl("notion_rate_limited", message, details);
    }

    if (status === 404 || code === APIErrorCode.ObjectNotFound) {
      return new CliErrorImpl("not_found", message, details);
    }

    if (status && status >= 500) {
      return new CliErrorImpl("notion_unavailable", message, details);
    }

    if (code === ClientErrorCode.RequestTimeout) {
      return new CliErrorImpl("notion_unavailable", message, details);
    }

    return new CliErrorImpl("notion_api_error", message, details);
  }

  if (error instanceof CliErrorImpl) {
    return error;
  }

  if (error instanceof Error) {
    return new CliErrorImpl("notion_api_error", error.message);
  }

  return new CliErrorImpl("notion_api_error", "Notion API request failed.");
}
