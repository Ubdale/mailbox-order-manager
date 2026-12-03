import { describe, expect, it, vi } from "vitest";
import {
  GoogleProvider,
  MicrosoftProvider,
  mockProviderOptionsFromEnv,
} from "@/src/providers/mockProvider";
import { createProviderFactory } from "@/src/providers/providerFactory";

const noSleep = (): Promise<void> => Promise.resolve();

describe("mock providers", () => {
  it.each([GoogleProvider, MicrosoftProvider])("%s always succeeds at failureRate 0", async (P) => {
    const provider = new P({ failureRate: 0, delayMs: 0 });
    for (let i = 0; i < 20; i++) {
      expect(await provider.provisionMailbox("mailbox1@a.io")).toEqual({ ok: true });
    }
  });

  it.each([GoogleProvider, MicrosoftProvider])("%s always fails at failureRate 1", async (P) => {
    const provider = new P({ failureRate: 1, delayMs: 0 });
    const result = await provider.provisionMailbox("mailbox1@a.io");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("mailbox1@a.io");
  });

  it("fails when random() is below the failure rate", async () => {
    const values = [0.1, 0.5];
    const provider = new GoogleProvider({
      failureRate: 0.2,
      delayMs: 0,
      random: () => values.shift() ?? 1,
    });
    expect((await provider.provisionMailbox("a@a.io")).ok).toBe(false);
    expect((await provider.provisionMailbox("b@a.io")).ok).toBe(true);
  });

  it("waits delayMs per call", async () => {
    const sleep = vi.fn(noSleep);
    const provider = new MicrosoftProvider({ failureRate: 0, delayMs: 1500, sleep });
    await provider.provisionMailbox("a@a.io");
    expect(sleep).toHaveBeenCalledWith(1500);
  });
});

describe("mockProviderOptionsFromEnv", () => {
  it("defaults to 20% failure and 2s delay", () => {
    expect(mockProviderOptionsFromEnv({})).toEqual({ failureRate: 0.2, delayMs: 2000 });
  });

  it("reads PROVIDER_FAILURE_RATE and PROVIDER_DELAY_MS", () => {
    expect(
      mockProviderOptionsFromEnv({ PROVIDER_FAILURE_RATE: "1", PROVIDER_DELAY_MS: "0" }),
    ).toEqual({ failureRate: 1, delayMs: 0 });
  });

  it("rejects out-of-range values", () => {
    expect(() => mockProviderOptionsFromEnv({ PROVIDER_FAILURE_RATE: "1.5" })).toThrow();
    expect(() => mockProviderOptionsFromEnv({ PROVIDER_DELAY_MS: "-1" })).toThrow();
  });
});

describe("createProviderFactory", () => {
  it("picks the implementation by provider name", () => {
    const factory = createProviderFactory({ failureRate: 0, delayMs: 0 });
    expect(factory("google")).toBeInstanceOf(GoogleProvider);
    expect(factory("microsoft")).toBeInstanceOf(MicrosoftProvider);
  });
});
