import "dotenv/config";
import bcrypt from "bcryptjs";
import { disconnectPrisma, getPrisma } from "../src/db/prisma";
import type { Role } from "../src/domain/types";

// Development-only credentials; also listed in the README.
const USERS: ReadonlyArray<{ email: string; password: string; role: Role }> = [
  { email: "admin@example.com", password: "admin123", role: "admin" },
  { email: "alice@example.com", password: "customer123", role: "customer" },
  { email: "bob@example.com", password: "customer123", role: "customer" },
];

async function main(): Promise<void> {
  const prisma = getPrisma();
  for (const { email, password, role } of USERS) {
    const passwordHash = await bcrypt.hash(password, 10);
    // Upsert so the seed can be re-run safely.
    await prisma.user.upsert({
      where: { email },
      update: { passwordHash, role },
      create: { email, passwordHash, role },
    });
    console.log(`Seeded ${role}: ${email}`);
  }
}

main()
  .catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => disconnectPrisma());
