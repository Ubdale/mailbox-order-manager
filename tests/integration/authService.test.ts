import { describe, expect, it } from "vitest";
import { getPrisma } from "@/src/db/prisma";
import { UnauthorizedError } from "@/src/errors";
import { AuthService } from "@/src/services/AuthService";
import { createUser } from "./factories";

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
