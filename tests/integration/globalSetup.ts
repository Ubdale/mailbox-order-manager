import "dotenv/config";
import { execSync } from "node:child_process";
import { getTestDatabaseUrl } from "./testDatabaseUrl";

/** Applies all migrations to the test database once before the integration suites. */
export default function setup(): void {
  execSync("npx prisma migrate deploy", {
    env: { ...process.env, DATABASE_URL: getTestDatabaseUrl() },
    stdio: "inherit",
  });
}
