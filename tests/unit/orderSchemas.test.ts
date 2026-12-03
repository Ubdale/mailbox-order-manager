import { describe, expect, it } from "vitest";
import {
  createOrderSchema,
  idempotencyKeySchema,
  listOrdersQuerySchema,
  loginSchema,
  signupSchema,
} from "@/src/validation/orderSchemas";

describe("createOrderSchema", () => {
  it("accepts a valid order and normalizes the domain", () => {
    expect(
      createOrderSchema.parse({ domain: "  Acme.COM ", provider: "google", mailboxCount: "5" }),
    ).toEqual({ domain: "acme.com", provider: "google", mailboxCount: 5 });
  });

  it.each([0, 51, 2.5, "abc"])("rejects mailboxCount %s", (mailboxCount) => {
    expect(
      createOrderSchema.safeParse({ domain: "acme.com", provider: "google", mailboxCount }).success,
    ).toBe(false);
  });

  it.each(["localhost", "-bad.com", "bad-.com", "a b.com", "acme..com", ""])(
    "rejects domain %j",
    (domain) => {
      expect(createOrderSchema.safeParse({ domain, provider: "google", mailboxCount: 1 }).success).toBe(
        false,
      );
    },
  );

  it("rejects unknown providers", () => {
    expect(
      createOrderSchema.safeParse({ domain: "acme.com", provider: "yahoo", mailboxCount: 1 }).success,
    ).toBe(false);
  });
});

describe("idempotencyKeySchema", () => {
  it("requires a non-empty key", () => {
    expect(idempotencyKeySchema.safeParse(undefined).success).toBe(false);
    expect(idempotencyKeySchema.safeParse("   ").success).toBe(false);
    expect(idempotencyKeySchema.parse(" k1 ")).toBe("k1");
  });
});

describe("listOrdersQuerySchema", () => {
  it("applies paging defaults and validates filters", () => {
    expect(listOrdersQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(listOrdersQuerySchema.parse({ status: "FAILED", provider: "microsoft", page: "2" })).toEqual({
      status: "FAILED",
      provider: "microsoft",
      page: 2,
      pageSize: 20,
    });
    expect(listOrdersQuerySchema.safeParse({ status: "DONE" }).success).toBe(false);
    expect(listOrdersQuerySchema.safeParse({ pageSize: "500" }).success).toBe(false);
  });
});

describe("signupSchema", () => {
  it("normalizes email and requires an 8+ character password", () => {
    expect(signupSchema.parse({ email: " New@Example.com ", password: "12345678" })).toEqual({
      email: "new@example.com",
      password: "12345678",
    });
    expect(signupSchema.safeParse({ email: "new@example.com", password: "1234567" }).success).toBe(false);
    expect(signupSchema.safeParse({ email: "not-an-email", password: "12345678" }).success).toBe(false);
  });
});

describe("loginSchema", () => {
  it("normalizes email", () => {
    expect(loginSchema.parse({ email: " Admin@Example.com ", password: "x" }).email).toBe(
      "admin@example.com",
    );
  });
});
