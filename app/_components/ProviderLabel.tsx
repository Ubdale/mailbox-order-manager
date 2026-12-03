import type { Provider } from "@/src/domain/types";
import { PROVIDER_LABELS } from "./format";

export function ProviderLogo({ provider }: { provider: Provider }) {
  return (
    <span className={`provider-logo ${provider}`} aria-hidden="true">
      {provider === "google" ? "G" : "M"}
    </span>
  );
}

export function ProviderLabel({ provider }: { provider: Provider }) {
  return (
    <span className="provider">
      <ProviderLogo provider={provider} />
      {PROVIDER_LABELS[provider]}
    </span>
  );
}
