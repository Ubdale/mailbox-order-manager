/**
 * The integration tests truncate tables, so refuse to run against anything
 * that does not look like a dedicated test database.
 */
export function getTestDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error("TEST_DATABASE_URL is not set (see .env.example)");
  }
  const dbName = new URL(url).pathname.replace(/^\//, "");
  if (!dbName.includes("test")) {
    throw new Error(`Refusing to run integration tests against "${dbName}": name must contain "test"`);
  }
  return url;
}
