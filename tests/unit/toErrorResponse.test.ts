import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  ForbiddenError,
  InvalidTransitionError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
  toErrorResponse,
} from "@/src/errors";

describe("toErrorResponse", () => {
  it.each([
    [new ValidationError("bad"), 400, "VALIDATION_ERROR"],
    [new NotFoundError("missing"), 404, "NOT_FOUND"],
    [new InvalidTransitionError("nope"), 409, "INVALID_TRANSITION"],
    [new ForbiddenError("denied"), 403, "FORBIDDEN"],
    [new UnauthorizedError("who?"), 401, "UNAUTHORIZED"],
  ] as const)("maps %s to %i", (err, status, code) => {
    const res = toErrorResponse(err);
    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error: { code, message: err.message } });
  });

  it("includes details when present", () => {
    const res = toErrorResponse(new NotFoundError("Order not found", { id: "o1" }));
    expect(res.body.error.details).toEqual({ id: "o1" });
  });

  it("maps a ZodError to a 400 with path + message issues", () => {
    const schema = z.object({ mailboxCount: z.number().int().min(1).max(50) });
    const parsed = schema.safeParse({ mailboxCount: 99 });
    if (parsed.success) throw new Error("expected failure");

    const res = toErrorResponse(parsed.error);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details).toEqual([
      { path: "mailboxCount", message: expect.any(String) },
    ]);
  });

  it("hides unknown errors behind a generic 500 and logs them", () => {
    const log = vi.fn();
    const boom = new Error("db password is hunter2");
    const res = toErrorResponse(boom, log);

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: "INTERNAL_ERROR", message: "Internal server error" },
    });
    expect(JSON.stringify(res.body)).not.toContain("hunter2");
    expect(log).toHaveBeenCalledWith("Unhandled error", boom);
  });
});
