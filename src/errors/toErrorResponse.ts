import { ZodError } from "zod";
import { AppError, ValidationError } from "./AppError";

export interface ErrorBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: unknown;
  };
}

export interface ErrorResponse {
  readonly status: number;
  readonly body: ErrorBody;
}

type Logger = (message: string, err: unknown) => void;

const defaultLogger: Logger = (message, err) => console.error(message, err);

/**
 * The single place that turns a thrown value into an HTTP status + JSON body.
 * Unknown errors are logged and returned as a generic 500, so no internals leak.
 */
export function toErrorResponse(err: unknown, log: Logger = defaultLogger): ErrorResponse {
  const appError = err instanceof ZodError ? ValidationError.fromZod(err) : err;

  if (appError instanceof AppError) {
    return {
      status: appError.httpStatus,
      body: {
        error: {
          code: appError.code,
          message: appError.message,
          ...(appError.details !== undefined ? { details: appError.details } : {}),
        },
      },
    };
  }

  log("Unhandled error", err);
  return {
    status: 500,
    body: { error: { code: "INTERNAL_ERROR", message: "Internal server error" } },
  };
}
