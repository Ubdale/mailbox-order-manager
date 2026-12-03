import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import { ValidationError, toErrorResponse } from "@/src/errors";

/** Wraps a route handler so every thrown error goes through the single error mapper. */
export function withErrorHandling<C>(
  handler: (request: Request, context: C) => Promise<Response>,
): (request: Request, context: C) => Promise<Response> {
  return async (request, context) => {
    try {
      return await handler(request, context);
    } catch (err) {
      // Let Next.js control-flow signals (redirect, notFound, prerender bailout) through.
      unstable_rethrow(err);
      const { status, body } = toErrorResponse(err);
      return Response.json(body, { status });
    }
  };
}

/** Parses a JSON body with a zod schema (ZodErrors become 400s via the error mapper). */
export async function parseJsonBody<S extends z.ZodType>(request: Request, schema: S): Promise<z.output<S>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ValidationError("Request body must be valid JSON");
  }
  return schema.parse(body);
}

/** Parses URL query parameters with a zod schema. */
export function parseQuery<S extends z.ZodType>(request: Request, schema: S): z.output<S> {
  return schema.parse(Object.fromEntries(new URL(request.url).searchParams));
}

/** Route context for dynamic segments like /api/orders/[id]. */
export interface IdRouteContext {
  params: Promise<{ id: string }>;
}
