// Launches Vitest with a normalized working directory.
// On Windows, a lowercase drive letter (e.g. `e:\project`, which Git Bash and some
// terminals produce) makes Node load two copies of Vitest, and every suite then fails
// with "Vitest failed to find the current suite". Upper-casing the drive avoids that.
import { spawnSync } from "node:child_process";
import path from "node:path";

const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const cli = path.join(cwd, "node_modules", "vitest", "vitest.mjs");

const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  cwd,
  stdio: "inherit",
});
process.exit(result.status ?? 1);
