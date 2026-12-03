import { z } from "zod";
import type { Provider } from "@/src/domain/types";
import type { MailboxProvider, ProvisionResult } from "./MailboxProvider";

export interface MockProviderOptions {
  /** 0..1, chance that a single provisionMailbox call fails. */
  readonly failureRate: number;
  /** Simulated latency per call. */
  readonly delayMs: number;
  /** Injectable for deterministic tests. Returns [0, 1). */
  readonly random?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
}

const envSchema = z.object({
  PROVIDER_FAILURE_RATE: z.coerce.number().min(0).max(1).default(0.2),
  PROVIDER_DELAY_MS: z.coerce.number().int().min(0).default(2000),
});

/** Reads PROVIDER_FAILURE_RATE / PROVIDER_DELAY_MS; throws on invalid values. */
export function mockProviderOptionsFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): MockProviderOptions {
  const parsed = envSchema.parse(env);
  return { failureRate: parsed.PROVIDER_FAILURE_RATE, delayMs: parsed.PROVIDER_DELAY_MS };
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Shared behaviour of the mock providers: delay, then succeed or fail at random. */
abstract class MockMailboxProvider implements MailboxProvider {
  abstract readonly name: Provider;
  protected abstract failureMessage(address: string): string;

  constructor(private readonly options: MockProviderOptions) {}

  async provisionMailbox(address: string): Promise<ProvisionResult> {
    const { delayMs, failureRate, random = Math.random, sleep = defaultSleep } = this.options;
    if (delayMs > 0) await sleep(delayMs);
    return random() < failureRate ? { ok: false, error: this.failureMessage(address) } : { ok: true };
  }
}

export class GoogleProvider extends MockMailboxProvider {
  readonly name = "google" as const;
  protected failureMessage(address: string): string {
    return `Google Workspace API error: could not create ${address} (simulated)`;
  }
}

export class MicrosoftProvider extends MockMailboxProvider {
  readonly name = "microsoft" as const;
  protected failureMessage(address: string): string {
    return `Microsoft Graph API error: could not create ${address} (simulated)`;
  }
}
