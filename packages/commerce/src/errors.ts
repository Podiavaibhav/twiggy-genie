import { ERROR_HTTP_STATUS, type ErrorCode } from "@twiggy/domain";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details?: Record<string, unknown>, statusCode?: number) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.details = details;
    this.statusCode = statusCode ?? ERROR_HTTP_STATUS[code] ?? 500;
  }

  toEnvelope() {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details ? { details: this.details } : {}),
      },
    };
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}

export function toPublicError(err: unknown): {
  statusCode: number;
  body: { error: { code: string; message: string; details?: Record<string, unknown> } };
} {
  if (isAppError(err)) {
    return { statusCode: err.statusCode, body: err.toEnvelope() };
  }
  return {
    statusCode: 500,
    body: {
      error: {
        code: "INTERNAL_ERROR",
        message: "Something went wrong while processing your request.",
      },
    },
  };
}
