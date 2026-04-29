# notion-cli

> 🚨 AI SLOP ALERT
> This project was generated with heavy AI assistance. Treat it like useful machinery, not sacred scripture.

A small, reliable Notion CLI for agents and humans.

`notion-cli` is boring infrastructure for Lucy-style agents: predictable auth, stable JSON output, and a narrow set of Notion read/comment operations that are easy to script.

## Why

Existing Notion CLIs are often too leaky for agent workflows:

- auth state can disagree with command auth
- output is inconsistent for programmatic use
- workspace/task workflows require too much prompt glue
- remote MCP is useful, but too black-boxy as the foundation

This project builds the CLI first, with a clean internal Notion interface underneath. Later, the same core can be exposed through MCP if useful.

```text
Notion auth/client layer
        ↓
Notion domain interface
        ↓
CLI commands
        ↓ optional later
MCP server wrapper
```

The prompt/agent layer should map higher-level concepts like `Tasks`, `Projects`, statuses, owners, PR URLs, and blockers onto this CLI. The CLI itself stays generic: pages, databases, users, search, and comments.

## Requirements

- Node.js >= 20
- A Notion integration/API token with access to the pages/databases you want to inspect

## Install and development

This package is currently private/local.

```bash
npm install
npm run dev -- --help
npm run build
npm run start -- --help
```

Useful scripts:

```bash
npm run dev -- <command>   # run from TypeScript sources
npm run build              # build dist/cli.js
npm run start -- <command> # run built CLI
npm run typecheck          # TypeScript check
npm test                   # Vitest suite
npm run test:smoke        # opt-in credential-aware integration smoke checks
npm run help               # top-level help
```

After `npm run build`, the package bin is `notion-cli` at `./dist/cli.js`.

## Auth model

### v1 implementation

v1 auth is intentionally simple: provide a Notion API token through `auth login`, stdin, or `NOTION_API_TOKEN`.

```bash
notion-cli auth login --token ntn_...
printf '%s' "$NOTION_TOKEN" | notion-cli auth login
notion-cli auth status
notion-cli auth logout
```

Saved tokens are written to:

```text
${XDG_CONFIG_HOME:-~/.config}/lucy-notion-cli/token.json
```

On Unix-like systems the config directory/file are written with private permissions where supported.

### Auth precedence

1. `NOTION_API_TOKEN` environment variable
2. saved token file
3. missing auth

If `NOTION_API_TOKEN` is set, it visibly overrides any saved token. `auth status` reports `envOverridesSaved`, and `auth login`/`auth logout` warn when the env token remains active.

```bash
NOTION_API_TOKEN=ntn_... notion-cli user me
notion-cli auth status --json
```

### OAuth product intent

The original product intent is browser OAuth by default, so an agent can authenticate with its own Notion account after being invited to a workspace. That is post-v1. v1 ships token-input login plus env fallback, while keeping the auth storage abstraction compatible with future OAuth tokens.

## Global flags

Global flags are accepted at the top level and apply to every command:

```bash
notion-cli --json search "Tasks"
notion-cli --raw db query <database-id>
notion-cli --debug user me
```

- `--json` emits a stable success/error envelope.
- `--raw` emits a JSON envelope that includes the raw Notion API payload where supported.
- `--debug` writes redacted debug events to stderr.
- Default output is human-readable and concise.

## JSON contract

Success output uses:

```json
{
  "ok": true,
  "data": {}
}
```

Error output with `--json` or `--raw` uses:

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

Token values in normal/debug output are redacted.

## v1 commands

Use `npm run dev --` before these examples while developing from source, or `npm run start --` after building.

### Auth

```bash
notion-cli auth status
notion-cli auth status --json
notion-cli auth login --token ntn_...
printf '%s' "ntn_..." | notion-cli auth login
notion-cli auth logout
```

### Users

```bash
notion-cli user me
notion-cli user me --json
notion-cli user list --json
```

Useful for proving which Notion account/integration is active and debugging workspace access.

### Search

```bash
notion-cli search "roadmap"
notion-cli search "roadmap" --type page
notion-cli search "Tasks" --type database --json
```

Search returns normalized page/database items with stable IDs, titles, URLs, object type, and parent info.

### Databases

```bash
notion-cli db list
notion-cli db list --json
notion-cli db schema <database-id-or-url-or-name> --json
notion-cli db query <database-id-or-url-or-name> --json
notion-cli db query <database-id-or-url-or-name> --filter filter.json --sort sort.json --json
notion-cli db query <database-id-or-url-or-name> --filter filter.json --sorts sorts.json --raw
```

`--filter` must point to a JSON object matching Notion's database filter shape.

`--sort` accepts either one sort object or an array of sort objects. `--sorts` accepts the same file shape and is an explicit plural alias.

Example `filter.json`:

```json
{
  "property": "Status",
  "status": {
    "equals": "Open"
  }
}
```

Example `sorts.json`:

```json
[
  {
    "property": "Updated",
    "direction": "descending"
  }
]
```

### Pages

```bash
notion-cli page get <page-id-or-url-or-title>
notion-cli page get <page-id-or-url-or-title> --json
notion-cli page read <page-id-or-url-or-title>
notion-cli page read <page-id-or-url-or-title> --json
```

Page refs may be UUIDs, Notion URLs, or titles resolved through search. Ambiguous title matches fail instead of guessing.

`page read` renders common blocks as markdown-ish text. v1 reads child blocks to max child depth 1 and uses placeholders for unsupported block types.

### Comments

```bash
notion-cli comment list <page-id-or-url-or-title>
notion-cli comment list <page-id-or-url-or-title> --json
notion-cli comment create <page-id-or-url-or-title> --text "Looks good"
notion-cli comment resolve <comment-id> --json
```

`comment resolve` is intentionally unsupported in v1. The public Notion API does not provide a direct way to resolve comments by ID, so the command returns an `unsupported_operation` error instead of pretending to work.

## Limitations and v1 scope

Implemented in v1:

- `auth status/login/logout`
- env token fallback via `NOTION_API_TOKEN`
- global `--json`, `--raw`, `--debug`
- `user me`, `user list`
- `search <query> --type page|database`
- `db list`, `db schema`, `db query` with JSON `--filter`, `--sort`, and `--sorts` files
- `page get`, `page read`
- `comment list`, `comment create`
- documented unsupported `comment resolve`

Not in v1 / post-v1 roadmap:

- browser OAuth as the default login flow
- page create/update/append/replace/archive
- database page creation/mutations
- interactive `--pick` disambiguation
- MCP server wrapper
- workspace-specific task/project semantics in the low-level CLI

Those mutation and MCP features remain product shape, not current CLI behavior.

## Validation

Run the automated checks before shipping changes:

```bash
npm run typecheck
npm test
npm run build
```

Normal automated checks do not require Notion credentials. Integration smoke checks are opt-in and skip cleanly when neither `NOTION_API_TOKEN` nor a saved token exists:

```bash
npm run test:smoke
```

The smoke script runs the TypeScript source CLI via local `tsx` (so run `npm install` first; no build is required). It always checks `auth status`, then only when credentials are available runs read-only commands: `user me` and `search`. Set `NOTION_SMOKE_SEARCH_QUERY` to override the default benign search query (`smoke`). It never performs writes, comments, or database/page mutations.

You can also inspect command help without credentials:

```bash
npm run dev -- --help
npm run dev -- auth --help
npm run dev -- db query --help
npm run dev -- page --help
npm run dev -- comment --help
```
