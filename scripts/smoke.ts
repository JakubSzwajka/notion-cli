#!/usr/bin/env tsx
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { resolveAuthToken } from "../src/auth/token.js";

const DEFAULT_SEARCH_QUERY = "smoke";

type SmokeCommand = {
  args: string[];
  name: string;
};

type CommandResult = {
  code: number | null;
  stderr: string;
  stdout: string;
};

async function main(): Promise<void> {
  const cliRunner = getLocalTsxBinary();
  const baseArgs = ["src/cli.ts"];

  console.log("notion-cli smoke: credential-aware read-only checks");
  console.log("Using TypeScript source CLI via local tsx; no build required.");

  await runRequiredCommand(cliRunner, [...baseArgs, "--json", "auth", "status"], "auth status");

  const auth = await resolveAuthToken(process.env);
  if (!auth.token) {
    console.log("SKIP: no NOTION_API_TOKEN or saved auth token found.");
    console.log("Set NOTION_API_TOKEN or run `npm run dev -- auth login --token <token>` to enable smoke checks.");
    return;
  }

  console.log(`Credentials found via ${auth.source}; running harmless read-only Notion commands.`);

  const searchQuery = process.env.NOTION_SMOKE_SEARCH_QUERY?.trim() || DEFAULT_SEARCH_QUERY;
  const commands: SmokeCommand[] = [
    { args: [...baseArgs, "--json", "user", "me"], name: "user me" },
    { args: [...baseArgs, "--json", "search", searchQuery], name: `search ${JSON.stringify(searchQuery)}` }
  ];

  for (const command of commands) {
    await runRequiredCommand(cliRunner, command.args, command.name);
  }

  console.log("PASS: smoke checks completed.");
}

async function runRequiredCommand(command: string, args: string[], name: string): Promise<void> {
  console.log(`$ ${formatCommand(command, args)}`);
  const result = await runCommand(command, args);

  if (result.code !== 0) {
    if (result.stdout.trim()) {
      console.error(result.stdout.trim());
    }
    if (result.stderr.trim()) {
      console.error(result.stderr.trim());
    }
    throw new Error(`Smoke command failed: ${name} (exit ${result.code ?? "unknown"})`);
  }

  const summary = summarizeJsonOutput(result.stdout);
  if (summary) {
    console.log(summary);
  }
}

function getLocalTsxBinary(): string {
  const binaryName = process.platform === "win32" ? "tsx.cmd" : "tsx";
  const binaryPath = join(process.cwd(), "node_modules", ".bin", binaryName);

  if (!existsSync(binaryPath)) {
    throw new Error(`Cannot find local tsx binary at ${binaryPath}. Run npm install first.`);
  }

  return binaryPath;
}

function runCommand(command: string, args: string[]): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"]
    });
    const stderr: Buffer[] = [];
    const stdout: Buffer[] = [];

    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({
        code,
        stderr: Buffer.concat(stderr).toString("utf8"),
        stdout: Buffer.concat(stdout).toString("utf8")
      });
    });
  });
}

function formatCommand(command: string, args: string[]): string {
  return [command, ...args].map(shellQuote).join(" ");
}

function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_./:=@-]+$/.test(value)) {
    return value;
  }

  return `'${value.replaceAll("'", "'\\''")}'`;
}

function summarizeJsonOutput(stdout: string): string | null {
  const trimmed = stdout.trim();
  if (!trimmed) {
    return null;
  }

  try {
    const parsed = JSON.parse(trimmed) as { data?: unknown; ok?: boolean };
    if (parsed.ok !== true || !parsed.data || typeof parsed.data !== "object") {
      return "ok=true";
    }

    const data = parsed.data as Record<string, unknown>;
    if ("authenticated" in data) {
      return `ok=true authenticated=${String(data.authenticated)} activeSource=${String(data.activeSource)}`;
    }

    if ("person" in data || "bot" in data || "name" in data) {
      return `ok=true user=${String(data.name ?? data.id ?? "unknown")}`;
    }

    if ("items" in data && Array.isArray(data.items)) {
      return `ok=true items=${data.items.length}`;
    }

    return "ok=true";
  } catch {
    return trimmed.split("\n")[0] ?? null;
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
