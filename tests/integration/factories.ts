import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { getPrisma } from "@/src/db/prisma";
import type { Role, User } from "@/src/domain/types";

/** Inserts a user directly. Pass a password only when the test logs in (hashing is slow). */
export async function createUser(role: Role = "customer", password?: string): Promise<User> {
  return getPrisma().user.create({
    data: {
      email: `${role}-${randomUUID()}@example.test`,
      passwordHash: password ? await bcrypt.hash(password, 4) : "x",
      role,
    },
    select: { id: true, email: true, role: true },
  });
}
