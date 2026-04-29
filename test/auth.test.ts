import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { getAuthPaths, saveToken, tokenFileMode } from "../src/auth/config.js";
import { redactToken, requireAuthToken, resolveAuthToken } from "../src/auth/token.js";
import { run } from "../src/cli.js";
import { CliErrorImpl } from "../src/errors.js";

async function tempEnv(extra: NodeJS.ProcessEnv = {}): Promise<NodeJS.ProcessEnv> {
  return {
    ...extra,
    XDG_CONFIG_HOME: await mkdtemp(join(tmpdir(), "notion-cli-auth-"))
  };
}

function createIo() {
  return {
    stderr: { write: vi.fn() },
    stdout: { write: vi.fn() }
  };
}

function lastWrite(write: ReturnType<typeof vi.fn>): string {
  return write.mock.calls.at(-1)?.[0] ?? "";
}

describe("auth token resolution", () => {
  it("resolves a saved token from XDG config home", async () => {
    const env = await tempEnv();

    await saveToken("secret_saved_token_123456", env, new Date("2026-04-29T18:00:00.000Z"));

    const resolved = await resolveAuthToken(env);

    expect(resolved).toMatchObject({
      envPresent: false,
      envOverridesSaved: false,
      source: "config",
      token: "secret_saved_token_123456"
    });
    expect(resolved.savedToken?.createdAt).toBe("2026-04-29T18:00:00.000Z");
  });

  it("lets NOTION_API_TOKEN override a saved token explicitly", async () => {
    const env = await tempEnv({ NOTION_API_TOKEN: "secret_env_token_123456" });

    await saveToken("secret_saved_token_123456", env);

    const resolved = await resolveAuthToken(env);

    expect(resolved).toMatchObject({
      envPresent: true,
      envOverridesSaved: true,
      source: "env",
      token: "secret_env_token_123456"
    });
  });

  it("reports missing auth through requireAuthToken", async () => {
    const env = await tempEnv();

    await expect(requireAuthToken(env)).rejects.toMatchObject({
      code: "auth_missing",
      message: expect.stringContaining("No Notion auth token found")
    } satisfies Partial<CliErrorImpl>);
  });

  it("redacts tokens without returning the full secret", () => {
    expect(redactToken("secret_really_long_token_value")).toBe("secret…alue");
    expect(redactToken("short")).toBe("[REDACTED]");
    expect(redactToken(null)).toBeNull();
  });
});

describe("auth CLI commands", () => {
  it("auth login writes token.json under XDG_CONFIG_HOME with restrictive file permissions", async () => {
    const env = await tempEnv();
    const io = createIo();
    const previousExitCode = process.exitCode;

    await run(["node", "notion-cli", "--json", "auth", "login", "--token", "secret_login_token_123456"], io as never, env);

    const payload = JSON.parse(lastWrite(io.stdout.write));
    const paths = getAuthPaths(env);
    const stored = JSON.parse(await readFile(paths.tokenFile, "utf8"));

    expect(payload).toMatchObject({
      data: { configPath: paths.tokenFile, saved: true, token: expect.not.stringContaining("secret_login_token_123456") },
      ok: true
    });
    expect(stored).toMatchObject({ token: "secret_login_token_123456", type: "notion_api_token", version: 1 });
    expect(paths.tokenFile).toContain(join(env.XDG_CONFIG_HOME!, "lucy-notion-cli", "token.json"));

    if (process.platform !== "win32") {
      expect((await stat(paths.tokenFile)).mode & 0o777).toBe(0o600);
      expect(await tokenFileMode(env)).toBe(0o600);
    }

    process.exitCode = previousExitCode;
  });

  it("auth status shows saved-token auth without exposing the token", async () => {
    const env = await tempEnv();
    const io = createIo();
    const previousExitCode = process.exitCode;

    await saveToken("secret_saved_status_token_123456", env);
    await run(["node", "notion-cli", "--json", "auth", "status"], io as never, env);

    const output = lastWrite(io.stdout.write);
    const payload = JSON.parse(output);

    expect(payload).toMatchObject({
      data: { activeSource: "config", authenticated: true, envOverridesSaved: false, savedTokenPresent: true },
      ok: true
    });
    expect(output).not.toContain("secret_saved_status_token_123456");

    process.exitCode = previousExitCode;
  });


  it("auth login emits a JSON envelope in raw mode", async () => {
    const env = await tempEnv();
    const io = createIo();
    const previousExitCode = process.exitCode;

    await run(["node", "notion-cli", "--raw", "auth", "login", "--token", "secret_login_raw_token_123456"], io as never, env);

    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(payload).toMatchObject({
      data: { raw: null, saved: true, token: expect.not.stringContaining("secret_login_raw_token_123456") },
      ok: true
    });

    process.exitCode = previousExitCode;
  });

  it("auth status emits a JSON envelope in raw mode", async () => {
    const env = await tempEnv();
    const io = createIo();
    const previousExitCode = process.exitCode;

    await saveToken("secret_saved_status_token_123456", env);
    await run(["node", "notion-cli", "--raw", "auth", "status"], io as never, env);

    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(payload).toMatchObject({
      data: { activeSource: "config", authenticated: true, raw: null, savedTokenPresent: true },
      ok: true
    });

    process.exitCode = previousExitCode;
  });

  it("auth status makes env override visible in human output and debug without leaking tokens", async () => {
    const env = await tempEnv({ NOTION_API_TOKEN: "secret_env_status_token_123456" });
    const io = createIo();
    const previousExitCode = process.exitCode;

    await saveToken("secret_saved_status_token_123456", env);
    await run(["node", "notion-cli", "--debug", "auth", "status"], io as never, env);

    const human = lastWrite(io.stdout.write);
    const debug = lastWrite(io.stderr.write);

    expect(human).toContain("environment (NOTION_API_TOKEN; overrides saved token)");
    expect(debug).toContain("resolved auth status");
    expect(`${human}\n${debug}`).not.toContain("secret_env_status_token_123456");
    expect(`${human}\n${debug}`).not.toContain("secret_saved_status_token_123456");

    process.exitCode = previousExitCode;
  });

  it("auth logout emits a JSON envelope in raw mode", async () => {
    const env = await tempEnv();
    const io = createIo();
    const previousExitCode = process.exitCode;

    await saveToken("secret_saved_logout_raw_token_123456", env);
    await run(["node", "notion-cli", "--raw", "auth", "logout"], io as never, env);

    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(payload).toMatchObject({
      data: { raw: null, removed: true },
      ok: true
    });

    process.exitCode = previousExitCode;
  });

  it("auth logout removes the saved token but warns when env auth remains active", async () => {
    const env = await tempEnv({ NOTION_API_TOKEN: "secret_env_logout_token_123456" });
    const io = createIo();
    const previousExitCode = process.exitCode;

    await saveToken("secret_saved_logout_token_123456", env);
    await run(["node", "notion-cli", "--json", "auth", "logout"], io as never, env);

    const payload = JSON.parse(lastWrite(io.stdout.write));
    const resolved = await resolveAuthToken(env);

    expect(payload).toMatchObject({
      data: { envPresent: true, note: "NOTION_API_TOKEN is still set and remains active.", removed: true },
      ok: true
    });
    expect(resolved).toMatchObject({ source: "env", token: "secret_env_logout_token_123456" });
    expect(await tokenFileMode(env)).toBeNull();

    process.exitCode = previousExitCode;
  });

  it("auth status reports missing auth without reading the real home directory", async () => {
    const env = await tempEnv();
    const io = createIo();
    const previousExitCode = process.exitCode;

    await run(["node", "notion-cli", "--json", "auth", "status"], io as never, env);

    const payload = JSON.parse(lastWrite(io.stdout.write));

    expect(payload).toMatchObject({
      data: { activeSource: "missing", authenticated: false, configPath: getAuthPaths(env).tokenFile },
      ok: true
    });

    process.exitCode = previousExitCode;
  });
});
