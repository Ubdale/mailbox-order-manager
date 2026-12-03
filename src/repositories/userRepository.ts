import type { Db } from "@/src/db/prisma";
import type { User, UserWithPasswordHash } from "@/src/domain/types";

export const userRepository = {
  async findByEmailWithPasswordHash(db: Db, email: string): Promise<UserWithPasswordHash | null> {
    return db.user.findUnique({
      where: { email },
      select: { id: true, email: true, role: true, passwordHash: true },
    });
  },

  async findById(db: Db, id: string): Promise<User | null> {
    return db.user.findUnique({
      where: { id },
      select: { id: true, email: true, role: true },
    });
  },
};
