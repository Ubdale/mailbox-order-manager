import "dotenv/config";
import { afterAll, beforeEach } from "vitest";
import { getTestDatabaseUrl } from "./testDatabaseUrl";

// Must run before anything calls getPrisma().
process.env.DATABASE_URL = getTestDatabaseUrl();

const { disconnectPrisma, getPrisma } = await import("@/src/db/prisma");

beforeEach(async () => {
  await getPrisma().$executeRawUnsafe(
    'TRUNCATE TABLE "audit_logs", "mailboxes", "orders", "users" RESTART IDENTITY CASCADE',
  );
});

afterAll(async () => {
  await disconnectPrisma();
});
