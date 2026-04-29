import { CliErrorImpl } from "../errors.js";
import { readSavedToken, type SavedToken } from "./config.js";

const REDACTED_PREFIX_LENGTH = 6;
const REDACTED_SUFFIX_LENGTH = 4;

export type AuthSource = "config" | "env" | "missing";

export type ResolvedAuthToken = {
  envPresent: boolean;
  envOverridesSaved: boolean;
  savedToken: SavedToken | null;
  source: AuthSource;
  token: string | null;
};

export function redactToken(token: string | null | undefined): string | null {
  if (!token) {
    return null;
  }

  if (token.length <= REDACTED_PREFIX_LENGTH + REDACTED_SUFFIX_LENGTH) {
    return "[REDACTED]";
  }

  return `${token.slice(0, REDACTED_PREFIX_LENGTH)}…${token.slice(-REDACTED_SUFFIX_LENGTH)}`;
}

export async function resolveAuthToken(env: NodeJS.ProcessEnv = process.env): Promise<ResolvedAuthToken> {
  const envToken = normalizeEnvToken(env.NOTION_API_TOKEN);
  const savedToken = await readSavedToken(env);

  if (envToken) {
    return {
      envPresent: true,
      envOverridesSaved: Boolean(savedToken),
      savedToken,
      source: "env",
      token: envToken
    };
  }

  if (savedToken) {
    return {
      envPresent: false,
      envOverridesSaved: false,
      savedToken,
      source: "config",
      token: savedToken.token
    };
  }

  return {
    envPresent: false,
    envOverridesSaved: false,
    savedToken: null,
    source: "missing",
    token: null
  };
}

export async function requireAuthToken(env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const resolved = await resolveAuthToken(env);

  if (!resolved.token) {
    throw new CliErrorImpl("auth_missing", "No Notion auth token found. Run 'notion-cli auth login --token <token>' or set NOTION_API_TOKEN.");
  }

  return resolved.token;
}

function normalizeEnvToken(token: string | undefined): string | null {
  const trimmed = token?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}
