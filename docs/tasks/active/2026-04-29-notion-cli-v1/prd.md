# Notion CLI v1

## Problem
The repository started from a product README and has no executable CLI, package setup, Notion client layer, auth persistence, command routing, JSON output contract, or tests. Existing generic Notion CLIs are too flaky for Lucy/agent usage because auth precedence, output shape, and workspace operations are inconsistent.

## Goal
Ship the smallest useful `notion-cli` implementation described by `README.md`: a boring, deterministic CLI with explicit auth behavior, stable JSON output, core Notion read/query/comment commands, and a clean internal Notion interface that can later be wrapped by MCP or higher-level Lucy PM tooling.

## Scope
- Bootstrap a TypeScript CLI project for `notion-cli` using Node.js >=20, ESM, npm scripts, `tsx` for development, a built bin, `commander`, `zod`, and `vitest`.
- Implement auth config storage at `${XDG_CONFIG_HOME:-~/.config}/lucy-notion-cli/token.json`, with temp config-home override support for tests, atomic writes, restrictive file permissions where supported, and token redaction everywhere.
- Support explicit env token fallback via `NOTION_API_TOKEN`, with visible precedence/warning behavior.
- Implement initial auth commands: `auth status`, `auth logout`, and v1 `auth login` as token input/storage. Browser OAuth remains post-v1 unless Notion integration credentials are provided later.
- Implement Notion API client/domain layer using `@notionhq/client`, with a pinned Notion API version, pagination policy, conservative retry/rate-limit handling, and SDK error normalization.
- Implement shared URL/UUID/title/name reference resolution for pages and databases, including ambiguity refusal.
- Implement core v1 commands from the README:
  - `user me`
  - `search <query> [--type page|database]`
  - `db list/schema/query`
  - `page get/read`
  - `comment list/create`
- Every command must support stable `--json`, `--raw`, and `--debug` behavior unless explicitly documented otherwise.
- Normalize errors into the README's `{ ok: false, error: ... }` shape for JSON mode, with concrete error codes and exit-code mapping.
- Add automated tests with mocked Notion responses/config files.
- Add project docs for setup, auth, and command examples.

## Collateral
- **Tests:** No test infrastructure exists yet. Need to add Vitest or equivalent, fixtures/mocks for Notion responses, temp config-home handling, stdout/stderr capture, and coverage for auth precedence, output shape, reference resolution, pagination, and command handlers.
- **Docs:** `README.md` must be updated from product sketch into usage/setup docs while preserving product intent. Add command examples and environment/auth behavior.
- **Config:** Add package/runtime config (`package.json`, TypeScript config, lint/format/test config if chosen). Runtime target is Node.js >=20 with ESM. Token storage path is `${XDG_CONFIG_HOME:-~/.config}/lucy-notion-cli/token.json`; env fallback is `NOTION_API_TOKEN`.
- **Observability:** No metrics/tracing needed for v1. Add `--debug` output that exposes request/decision context, resolver decisions, pagination/debug metadata, and API error context without leaking tokens.
- **Schema:** No local database schema. Notion database property schemas must be normalized in API output.

## Key cases
- A user can run `notion-cli auth login` to store a Notion API token for v1, then `notion-cli auth status` to see whether saved token or env token is active.
- If `NOTION_API_TOKEN` is set, commands clearly report that env auth is being used instead of silently ignoring saved config.
- `notion-cli user me --json` returns stable `{ ok: true, data: ... }` output for authenticated accounts.
- `notion-cli search "Tasks" --json` returns stable page/database refs with IDs, titles, URLs, object type, and parent info.
- Ambiguous page/database title refs are refused unless future interactive picking is explicitly requested.
- Database schema/query commands expose normalized properties and keep raw Notion responses available behind `--raw`.
- Page read/get commands resolve URL, UUID, or title search and produce readable markdown-ish output for human mode.
- Comment list/create works where the Notion API supports it; unsupported resolution behavior is documented instead of faked.
- JSON errors use the README's stable `ok:false` error contract, concrete normalized error codes, and helpful exit codes.

## Out of scope
- Browser OAuth in v1. V1 `auth login` stores a Notion API token; OAuth-compatible storage is kept so browser OAuth can be added later.
- MCP server wrapper.
- Fancy TUI or interactive workflows beyond optional explicit `--pick` later.
- Workspace-specific Tasks/Projects semantics in the low-level CLI.
- Post-v1 mutation commands such as page create/update/archive and database create-page, unless explicitly pulled forward later.
- Full Notion clone or complete mutation coverage beyond the v1 milestone.
- Comment resolve if unsupported by the public Notion API.

## Notes
- Branch: TBD
- Relevant files: `README.md`; new project files under repo root and `src/`; tests under `test/` or `src/**/*.test.ts` depending on chosen runner.
- Repo status: not currently initialized as a git repository; decide before implementation whether to `git init` here or build inside a parent/versioned repo.
- KB links: none
