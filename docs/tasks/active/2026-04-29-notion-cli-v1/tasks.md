# Tasks

Overall status: done

## T1 Bootstrap TypeScript CLI project
- status: done
- deps: []
- notes: Create the package/runtime foundation for a distributable `notion-cli`: `package.json`, TypeScript config, source entrypoint, executable bin wiring, and basic dev scripts. Use a boring Node.js ESM setup targeting Node >=20 with npm scripts, `tsx` for dev, `tsup` or equivalent for a built bin, `vitest` for tests, `commander` for CLI parsing, and `zod` for config/output validation. Validation: `notion-cli --help` or equivalent local script runs without Notion credentials.

## T2 Define output, errors, and API contracts
- status: done
- deps: [T1]
- notes: Added CLI parsing globals (`--json`, `--raw`, `--debug`), stable success/error envelope helpers, concrete error codes and exit-code mapping, concise human output utilities, debug redaction helpers, normalized output schemas, and pinned API version/pagination/retry policy. Validation: tests cover success output, JSON errors, debug redaction, unknown command behavior, and schema validation.

## T3 Implement auth config and token resolution
- status: done
- deps: [T1, T2]
- notes: Implement token storage at `${XDG_CONFIG_HOME:-~/.config}/lucy-notion-cli/token.json`, env fallback via `NOTION_API_TOKEN`, and explicit precedence reporting so stale env auth is never invisible. For v1, `auth login` stores a pasted/injected Notion API token; browser OAuth is deliberately post-v1 but the storage abstraction must not block it later. Include XDG config behavior, file permissions, atomic writes, temp config dir support for tests, and token redaction rules. Validation: tests cover saved token, env token override, missing token, logout, login write, file permissions where supported, and token redaction.

## T4 Build Notion client/domain layer
- status: done
- deps: [T3]
- notes: Wrap `@notionhq/client` behind a small internal interface so command handlers and resolvers do not depend directly on SDK response shapes. Include normalized low-level ports for users, search, database retrieval/query, page/block retrieval, and comments; preserve raw responses behind `--raw`. Validation: fixture-based tests prove normalized JSON is stable and raw responses remain available with `--raw`. Implemented reusable Notion domain client, normalizers, pagination/retry helper, API error normalization, and auth-backed SDK factory.

## T5 Implement shared reference resolution
- status: done
- deps: [T2, T4]
- notes: Implement URL/UUID/title/name parsing and unambiguous page/database resolution on top of the Notion domain/search port, including `ambiguous_*_ref` and `not_found` errors. This avoids duplicating fuzzy resolution behavior across db/page/comment commands without leaking the SDK into command handlers. Validation: tests cover UUIDs, Notion URLs, exact/partial title search, ambiguous matches, missing matches, and JSON error shapes.

## T6 Implement user and search commands
- status: done
- deps: [T4]
- notes: Implement `user me`, optionally `user list` if cheap, and `search <query> --type page|database`; all commands must support `--json`, `--raw`, and `--debug`. Search output must include stable IDs, titles, URLs, object type, and parent info for disambiguation. Validation: mocked Notion tests cover page/database filtering, empty results, human output, raw output, debug output, and API errors.

## T7 Implement database commands
- status: done
- deps: [T5]
- notes: Implement `db list`, `db schema <database-id|name>`, and `db query <database-id|name> --filter filter.json --sort sort.json`; all commands must support `--json`, `--raw`, and `--debug`. Resolve database refs through the shared resolver. Validation: tests cover schema normalization, query payload loading, pagination, ambiguous database refs, raw output, and debug redaction.

## T8 Implement page commands
- status: done
- deps: [T5]
- notes: Implement `page get <page-id|url|title>` and `page read <page-id|url|title>`; all commands must support `--json`, `--raw`, and `--debug`. Define page-read rendering for common block types, child-block recursion depth, pagination, and unsupported-block placeholders. Validation: tests cover ref resolution, ambiguous title errors, unsupported block fallback, pagination, JSON/raw output, and human/readable output.

## T9 Implement comment commands and API limitation docs
- status: done
- deps: [T5, T8]
- notes: Implement `comment list <page-id|url>` and `comment create <page-id|url> --text "..."`; all commands must support `--json`, `--raw`, and `--debug`. Investigate whether comment resolution is supported by the public Notion API; if not, document the limitation instead of adding fake behavior. Validation: tests cover list/create payloads, page resolution, raw/debug output, and documented unsupported resolve behavior.

## T10 Update README and usage docs
- status: done
- deps: [T2, T3, T6, T7, T8, T9]
- notes: Convert `README.md` from a pure product sketch into install/setup/usage docs while preserving the rationale and product shape. Clearly separate v1 commands from later mutation commands, and state that README's OAuth-default language is product intent/post-v1 while v1 implementation is token-input login plus env fallback. Document auth precedence, token path, JSON contract, command examples, limitations, and test commands. Validation: README examples match implemented commands.

## T11 Add integration smoke checks
- status: done
- deps: [T6, T7, T8, T9, T10]
- notes: Add a credential-aware smoke script or documented manual checklist that runs harmless read-only commands when `NOTION_API_TOKEN` or saved auth exists. It should skip cleanly without credentials in CI/local tests. Validation: normal automated tests pass without credentials; smoke checks are opt-in. Implemented `scripts/smoke.ts` and `npm run test:smoke`, with README usage docs and skip validation using temp config/no env token.
