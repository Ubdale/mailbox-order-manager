import { describe, expect, it } from "vitest";
import { getPrisma } from "@/src/db/prisma";
import { UnauthorizedError, ValidationError } from "@/src/errors";
import { AuthService } from "@/src/services/AuthService";
import { createUser } from "./factories";

describe("AuthService.signup", () => {
  it("creates a customer with a bcrypt hash that can then log in", async () => {
    const auth = new AuthService(getPrisma());

    const user = await auth.signup({ email: "new@example.test", password: "long-enough" });

    expect(user).toMatchObject({ email: "new@example.test", role: "customer" });
    const row = await getPrisma().user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(row.passwordHash).not.toContain("long-enough");
    await expect(auth.login({ email: "new@example.test", password: "long-enough" })).resolves.toEqual(user);
  });

  it("rejects an email that is already registered with a 400 on the email field", async () => {
    const existing = await createUser("admin");
    const auth = new AuthService(getPrisma());

    const attempt = auth.signup({ email: existing.email, password: "long-enough" });

    await expect(attempt).rejects.toBeInstanceOf(ValidationError);
    await expect(attempt).rejects.toMatchObject({ details: [{ path: "email" }] });
    expect(await getPrisma().user.count()).toBe(1);
  });
});

describe("AuthService.login", () => {
  it("returns the user for correct credentials, without the password hash", async () => {
    const user = await createUser("admin", "s3cret-pass");

    const result = await new AuthService(getPrisma()).login({ email: user.email, password: "s3cret-pass" });

    expect(result).toEqual({ id: user.id, email: user.email, role: "admin" });
    expect(result).not.toHaveProperty("passwordHash");
  });

  it("gives the same error for a wrong password and an unknown email", async () => {
    const user = await createUser("customer", "right");
    const auth = new AuthService(getPrisma());

    const wrongPassword = auth.login({ email: user.email, password: "wrong" });
    const unknownEmail = auth.login({ email: "nobody@example.test", password: "right" });

    await expect(wrongPassword).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(unknownEmail).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(wrongPassword).rejects.toThrow("Invalid email or password");
    await expect(unknownEmail).rejects.toThrow("Invalid email or password");
  });
});
