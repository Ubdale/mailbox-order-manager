import type { Provider } from "@/src/domain/types";

export type ProvisionResult = { readonly ok: true } | { readonly ok: false; readonly error: string };

/** Strategy interface: one implementation per mailbox provider. */
export interface MailboxProvider {
  readonly name: Provider;
  /** Expected failures are returned as `{ ok: false }`; callers also treat a throw as a failure. */
  provisionMailbox(address: string): Promise<ProvisionResult>;
}
