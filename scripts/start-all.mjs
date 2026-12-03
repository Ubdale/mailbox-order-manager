// Runs the web app (`next start`) and the worker (`tsx src/worker/index.ts`)
// in one container, for hosts whose free tier has no separate background
// worker (e.g. Render's free web service).
//
// Both are started directly with Node (no npm/shell layers in between), so a
// stop signal reaches the real processes. If either exits, the other is
// stopped and this script exits, so the host restarts the whole service
// instead of running half of it.
import { spawn } from "node:child_process";
import path from "node:path";

const bin = (...parts) => path.join(process.cwd(), "node_modules", ...parts);

const processes = [
  { name: "web", args: [bin("next", "dist", "bin", "next"), "start"] },
  { name: "worker", args: [bin("tsx", "dist", "cli.mjs"), "src/worker/index.ts"] },
];

const children = processes.map(({ name, args }) => {
  const child = spawn(process.execPath, args, { stdio: "inherit" });
  child.on("exit", (code, signal) => {
    console.log(`[start-all] ${name} exited (${signal ?? `code ${code}`})`);
    shutdown(code ?? 1);
  });
  return child;
});

let shuttingDown = false;

function shutdown(exitCode) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
  }
  process.exitCode = exitCode;
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => shutdown(0));
}
