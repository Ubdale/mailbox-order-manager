import type { Db } from "@/src/db/prisma";
import type { Role, User, UserWithPasswordHash } from "@/src/domain/types";

export const userRepository = {
  async findByEmailWithPasswordHash(db: Db, email: string): Promise<UserWithPasswordHash | null> {
    return db.user.findUnique({
      where: { email },
      select: { id: true, email: true, role: true, passwordHash: true },
    });
  },

  /** Throws Prisma error P2002 if the email is already registered. */
  async create(db: Db, data: { email: string; passwordHash: string; role: Role }): Promise<User> {
    return db.user.create({ data, select: { id: true, email: true, role: true } });
  },

  async findById(db: Db, id: string): Promise<User | null> {
    return db.user.findUnique({
      where: { id },
      select: { id: true, email: true, role: true },
    });
  },
};
