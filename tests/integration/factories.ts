import { randomUUID } from "node:crypto";
import { getPrisma } from "@/src/db/prisma";
import type { Role, User } from "@/src/domain/types";

/** Inserts a user directly (no password check needed in tests). */
export async function createUser(role: Role = "customer"): Promise<User> {
  return getPrisma().user.create({
    data: { email: `${role}-${randomUUID()}@example.test`, passwordHash: "x", role },
    select: { id: true, email: true, role: true },
  });
}
