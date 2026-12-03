import bcrypt from "bcryptjs";
import { getPrisma } from "@/src/db/prisma";
import type { User } from "@/src/domain/types";
import { UnauthorizedError } from "@/src/errors";
import type { PrismaClient } from "@/src/generated/prisma/client";
import { userRepository } from "@/src/repositories/userRepository";
import type { LoginInput } from "@/src/validation/orderSchemas";

// Compared against when the email is unknown, so both failure paths take the same time.
const DUMMY_HASH = bcrypt.hashSync("timing-equalizer", 10);

const INVALID_CREDENTIALS = "Invalid email or password";

export class AuthService {
  constructor(private readonly prisma: PrismaClient) {}

  /** Same error for unknown email and wrong password. */
  async login({ email, password }: LoginInput): Promise<User> {
    const user = await userRepository.findByEmailWithPasswordHash(this.prisma, email);
    const passwordOk = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !passwordOk) throw new UnauthorizedError(INVALID_CREDENTIALS);
    return { id: user.id, email: user.email, role: user.role };
  }

  /** Re-reads the user so deleted users or changed roles take effect immediately. */
  async getUser(userId: string): Promise<User | null> {
    return userRepository.findById(this.prisma, userId);
  }
}

let instance: AuthService | undefined;

export function getAuthService(): AuthService {
  instance ??= new AuthService(getPrisma());
  return instance;
}
