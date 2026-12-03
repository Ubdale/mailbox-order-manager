import type { Provider } from "@/src/domain/types";
import type { MailboxProvider } from "./MailboxProvider";
import {
  GoogleProvider,
  MicrosoftProvider,
  mockProviderOptionsFromEnv,
  type MockProviderOptions,
} from "./mockProvider";

export type MailboxProviderFactory = (provider: Provider) => MailboxProvider;

/** Picks the provider implementation by `order.provider`. */
export function createProviderFactory(
  options: MockProviderOptions = mockProviderOptionsFromEnv(),
): MailboxProviderFactory {
  return (provider) => {
    switch (provider) {
      case "google":
        return new GoogleProvider(options);
      case "microsoft":
        return new MicrosoftProvider(options);
      default: {
        const unknown: never = provider;
        throw new Error(`Unknown provider: ${String(unknown)}`);
      }
    }
  };
}
