import { NotFoundError } from "@/src/errors";
import { withErrorHandling } from "@/src/http/handlers";

/**
 * Any /api path with no route of its own. Returns the standard JSON error
 * body instead of Next.js's HTML 404 page.
 */
const notFound = withErrorHandling(async (request: Request) => {
  throw new NotFoundError(`No API route for ${request.method} ${new URL(request.url).pathname}`);
});

export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
