import "dotenv/config";
import { z } from "zod";
import { disconnectPrisma } from "@/src/db/prisma";
import { createProvisioningService } from "@/src/services/ProvisioningService";

// Usage: npm run worker            poll every WORKER_POLL_INTERVAL_MS (default 3s)
//        npm run worker -- --once  recover stale orders, process all PENDING, exit

const once = process.argv.includes("--once");
const pollIntervalMs = z.coerce
  .number()
  .int()
  .min(100)
  .default(3000)
  .parse(process.env.WORKER_POLL_INTERVAL_MS);

let stopping = false;
let wake: (() => void) | undefined;

function requestStop(signal: string): void {
  if (stopping) return;
  stopping = true;
  console.log(`[worker] ${signal} received, finishing the current order then exiting...`);
  wake?.();
}
process.on("SIGINT", () => requestStop("SIGINT"));
process.on("SIGTERM", () => requestStop("SIGTERM"));

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    wake = () => {
      clearTimeout(timer);
      resolve();
    };
  });
}

async function main(): Promise<void> {
  const service = createProvisioningService();
  console.log(once ? "[worker] running once" : `[worker] polling every ${pollIntervalMs}ms`);

  do {
    try {
      await service.recoverStaleOrders();
      await service.drain(() => stopping);
    } catch (err) {
      // E.g. database unavailable: log and try again on the next tick.
      console.error("[worker] tick failed", err);
      if (once) throw err;
    }
    if (!once && !stopping) await sleep(pollIntervalMs);
  } while (!once && !stopping);
}

main()
  .catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => disconnectPrisma());
