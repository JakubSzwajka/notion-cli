# notion-cli

A small, reliable Notion CLI for agents and humans.

Goal: replace flaky generic Notion CLIs with a boring tool that exposes the Notion operations Lucy actually needs, with stable JSON output and predictable auth.

## Why

Existing CLIs are too leaky:

- auth state can disagree with command auth
- output is inconsistent for agent usage
- workspace/task workflows require too much prompt glue
- remote MCP is useful, but too black-boxy as the foundation

This project should be boring infrastructure. No clever raccoon architecture.

## Product shape

Build a CLI first, with a clean internal Notion interface underneath. Later, expose the same core through MCP if useful.

```text
Notion auth/client layer
        ↓
Notion domain interface
        ↓
CLI commands
        ↓ optional later
MCP server wrapper
```

The prompt/agent layer should map higher-level concepts like `Tasks`, `Projects`, statuses, owners, PR URLs, and blockers onto this CLI. The CLI itself should stay generic enough to operate on Notion pages/databases without hardcoding one workspace too deeply.

## Auth requirement

Preferred auth: browser OAuth through Notion/Google account, so the agent can authenticate with its own Notion account after being invited to the workspace.

Important distinction:

- Notion API itself uses Notion integration OAuth / bearer tokens.
- The user may sign into Notion using Google during the browser flow.
- We want an OAuth flow where the resulting token belongs to the agent's Notion user/workspace access, not Kuba's personal shell env.

Minimum acceptable v1 auth:

```bash
notion-cli auth login
notion-cli auth status
notion-cli auth logout
```

Token storage:

```text
~/.config/lucy-notion-cli/token.json
```

Auth must never silently prefer stale env vars over saved OAuth state. If env override exists, commands should print that fact clearly.

Optional fallback:

```bash
NOTION_API_TOKEN=ntn_... notion-cli ...
```

But OAuth should be the default path.

## Core commands

### Search

```bash
notion-cli search "query"
notion-cli search "query" --json
notion-cli search "query" --type page
notion-cli search "query" --type database
```

Needs to return stable IDs, titles, URLs, object type, and enough parent info to disambiguate.

### Pages

```bash
notion-cli page get <page-id|url|title> --json
notion-cli page read <page-id|url|title>
notion-cli page create --title "Title" --parent <page-id|database-id> --content file.md
notion-cli page update <page-id|url> --title "New title"
notion-cli page append <page-id|url> --content "markdown/plain text"
notion-cli page replace <page-id|url> --content file.md
notion-cli page archive <page-id|url>
```

Required behavior:

- resolve by URL, UUID, or title search
- refuse ambiguous title matches unless `--pick` or exact ID is provided
- support `--json` everywhere
- readable markdown-ish output for `page read`

### Databases

```bash
notion-cli db list --json
notion-cli db schema <database-id|name> --json
notion-cli db query <database-id|name> --json
notion-cli db query <database-id|name> --filter filter.json --sort sort.json --json
notion-cli db create-page <database-id|name> --title "Title" --prop "Status=Open" --json
```

Required behavior:

- expose property schema clearly
- normalize Notion property values into agent-friendly JSON
- preserve raw Notion response behind `--raw` for debugging

### Comments

```bash
notion-cli comment list <page-id|url> --json
notion-cli comment create <page-id|url> --text "Looks good"
notion-cli comment resolve <comment-id>
```

If Notion API cannot resolve comments directly, document the limitation instead of pretending.

### Users

```bash
notion-cli user me --json
notion-cli user list --json
```

Useful for proving which account authenticated and debugging workspace access.

## Output contract

Every command should support:

```bash
--json
--raw
--debug
```

Default human output can be pretty, but JSON must be stable and boring.

Error format for `--json`:

```json
{
  "ok": false,
  "error": {
    "code": "ambiguous_page_ref",
    "message": "Multiple pages matched 'Tasks'",
    "details": {}
  }
}
```

Success format can be command-specific, but should include:

```json
{
  "ok": true,
  "data": {}
}
```

## Agent ergonomics

The CLI should optimize for agent usage:

- deterministic output
- no interactive prompts unless explicitly requested
- `--pick` for interactive disambiguation in human mode only
- helpful exit codes
- concise errors
- command examples in `--help`
- no hidden auth precedence nonsense

## Implementation preference

Likely stack:

- TypeScript
- Bun or Node
- `@notionhq/client` for official API operations
- OAuth library if implementing public integration login
- `zod` for config and output validation
- test fixtures for Notion responses

Potential complication: Notion user OAuth may require registering a public integration and maintaining OAuth client credentials. If that gets annoying, start with API token fallback but keep the auth abstraction designed for OAuth.

## v1 milestone

Ship the smallest useful thing:

1. `auth status/logout` plus token config model
2. env token fallback with explicit warning
3. `user me`
4. `search`
5. `db list/schema/query`
6. `page get/read`
7. `comment list/create`

After that, add create/update/archive flows.

## Non-goals

- Full Notion clone
- Fancy TUI
- Silent fuzzy behavior
- MCP-first design
- Workspace-specific task semantics in the low-level CLI

Task/project semantics belong in prompts or a thin Lucy PM wrapper above this CLI.
