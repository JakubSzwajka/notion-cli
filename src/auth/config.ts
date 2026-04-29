import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, chmod, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

import { z } from "zod";

import { CliErrorImpl } from "../errors.js";

const APP_CONFIG_DIR = "lucy-notion-cli";
const TOKEN_FILE = "token.json";

export const savedTokenSchema = z.object({
  createdAt: z.string().datetime(),
  token: z.string().min(1),
  type: z.enum(["notion_api_token", "oauth_access_token"]).default("notion_api_token"),
  version: z.literal(1)
});

export type SavedToken = z.infer<typeof savedTokenSchema>;

export type AuthPaths = {
  configDir: string;
  tokenFile: string;
};

export function getAuthPaths(env: NodeJS.ProcessEnv = process.env): AuthPaths {
  const configHome = env.XDG_CONFIG_HOME && env.XDG_CONFIG_HOME.trim().length > 0
    ? env.XDG_CONFIG_HOME
    : join(homedir(), ".config");
  const configDir = join(configHome, APP_CONFIG_DIR);

  return {
    configDir,
    tokenFile: join(configDir, TOKEN_FILE)
  };
}

export async function readSavedToken(env: NodeJS.ProcessEnv = process.env): Promise<SavedToken | null> {
  const { tokenFile } = getAuthPaths(env);

  try {
    const raw = await readFile(tokenFile, "utf8");
    return savedTokenSchema.parse(JSON.parse(raw));
  } catch (error) {
    if (isMissingFileError(error)) {
      return null;
    }

    if (error instanceof SyntaxError || error instanceof z.ZodError) {
      throw new CliErrorImpl("auth_invalid", `Invalid auth token file at ${tokenFile}. Run 'notion-cli auth login --token <token>' to replace it.`, {
        path: tokenFile
      });
    }

    throw error;
  }
}

export async function removeSavedToken(env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  const { tokenFile } = getAuthPaths(env);

  try {
    await rm(tokenFile);
    return true;
  } catch (error) {
    if (isMissingFileError(error)) {
      return false;
    }

    throw error;
  }
}

export async function saveToken(token: string, env: NodeJS.ProcessEnv = process.env, now: Date = new Date()): Promise<SavedToken> {
  const trimmedToken = token.trim();

  if (trimmedToken.length === 0) {
    throw new Error("Token cannot be empty.");
  }

  const paths = getAuthPaths(env);
  const savedToken = savedTokenSchema.parse({
    createdAt: now.toISOString(),
    token: trimmedToken,
    type: "notion_api_token",
    version: 1
  });
  const tempFile = join(dirname(paths.tokenFile), `.token.${process.pid}.${randomUUID()}.tmp`);

  await mkdir(paths.configDir, { mode: 0o700, recursive: true });
  await chmodIfSupported(paths.configDir, 0o700);
  await writeFile(tempFile, `${JSON.stringify(savedToken, null, 2)}\n`, { mode: 0o600 });
  await chmodIfSupported(tempFile, 0o600);
  await rename(tempFile, paths.tokenFile);
  await chmodIfSupported(paths.tokenFile, 0o600);

  return savedToken;
}

export async function tokenFileExists(env: NodeJS.ProcessEnv = process.env): Promise<boolean> {
  try {
    await access(getAuthPaths(env).tokenFile, constants.F_OK);
    return true;
  } catch (error) {
    if (isMissingFileError(error)) {
      return false;
    }

    throw error;
  }
}

export async function tokenFileMode(env: NodeJS.ProcessEnv = process.env): Promise<number | null> {
  const { tokenFile } = getAuthPaths(env);

  try {
    const fileStat = await stat(tokenFile);
    return fileStat.mode & 0o777;
  } catch (error) {
    if (isMissingFileError(error)) {
      return null;
    }

    throw error;
  }
}

async function chmodIfSupported(path: string, mode: number): Promise<void> {
  if (process.platform === "win32") {
    return;
  }

  await chmod(path, mode);
}

function isMissingFileError(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "ENOENT");
}
