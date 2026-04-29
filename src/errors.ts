import { z } from "zod";

export const errorCodeSchema = z.enum([
  "unknown_command",
  "invalid_arguments",
  "validation_error",
  "auth_missing",
  "auth_invalid",
  "notion_api_error",
  "notion_rate_limited",
  "notion_unavailable",
  "not_found",
  "ambiguous_page_ref",
  "ambiguous_database_ref",
  "unsupported_operation",
  "internal_error"
]);

export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const exitCodeByErrorCode: Record<ErrorCode, number> = {
  ambiguous_database_ref: 3,
  ambiguous_page_ref: 3,
  auth_invalid: 4,
  auth_missing: 4,
  internal_error: 1,
  invalid_arguments: 2,
  notion_api_error: 5,
  notion_rate_limited: 6,
  notion_unavailable: 7,
  not_found: 3,
  unknown_command: 2,
  unsupported_operation: 8,
  validation_error: 2
};

export const errorDetailsSchema = z.record(z.string(), z.unknown());

export const cliErrorSchema = z.object({
  code: errorCodeSchema,
  details: errorDetailsSchema.default({}),
  message: z.string().min(1)
});

export type CliError = z.infer<typeof cliErrorSchema>;

export class CliErrorImpl extends Error {
  readonly code: ErrorCode;
  readonly details: Record<string, unknown>;
  readonly exitCode: number;

  constructor(code: ErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "CliError";
    this.code = code;
    this.details = details;
    this.exitCode = exitCodeByErrorCode[code];
  }
}

export function createCliError(
  code: ErrorCode,
  message: string,
  details: Record<string, unknown> = {}
): CliError {
  return cliErrorSchema.parse({ code, details, message });
}

export function getExitCode(error: CliError): number {
  return exitCodeByErrorCode[error.code];
}

export function normalizeUnknownError(error: unknown): CliError {
  if (error instanceof CliErrorImpl) {
    return createCliError(error.code, error.message, error.details);
  }

  if (error instanceof Error) {
    return createCliError("internal_error", error.message);
  }

  return createCliError("internal_error", "An unexpected error occurred.");
}
