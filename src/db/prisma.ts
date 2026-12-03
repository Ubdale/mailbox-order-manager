import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "@/src/generated/prisma/client";

/** Either the root client or a client bound to an open transaction. */
export type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Interactive-transaction limits. Prisma's defaults (2s to start, 5s to run)
 * are too tight for a remote database: opening a fresh TLS connection to a
 * hosted Postgres can take longer than 2s on its own.
 */
const TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const;

export function createPrismaClient(connectionString: string | undefined = process.env.DATABASE_URL): PrismaClient {
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
    transactionOptions: TRANSACTION_OPTIONS,
  });
}

// Reuse one client across Next.js dev hot reloads.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export function getPrisma(): PrismaClient {
  globalForPrisma.prisma ??= createPrismaClient();
  return globalForPrisma.prisma;
}

export async function disconnectPrisma(): Promise<void> {
  await globalForPrisma.prisma?.$disconnect();
  globalForPrisma.prisma = undefined;
}
