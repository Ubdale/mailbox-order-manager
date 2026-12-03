"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PROVIDERS, type Provider } from "@/src/domain/types";
import { ErrorAlert, readApiError, type ApiErrorInfo } from "../../_components/apiClient";
import { PROVIDER_LABELS } from "../../_components/format";
import { ProviderLogo } from "../../_components/ProviderLabel";

const PROVIDER_SUBTITLES: Record<Provider, string> = {
  google: "Gmail, Drive, Meet",
  microsoft: "Outlook, OneDrive, Teams",
};

function previewAddresses(domain: string, count: number): string {
  const d = domain.trim().toLowerCase() || "yourdomain.com";
  if (!Number.isInteger(count) || count < 1) return `mailbox1@${d}`;
  if (count === 1) return `mailbox1@${d}`;
  if (count === 2) return `mailbox1@${d}, mailbox2@${d}`;
  return `mailbox1@${d}, mailbox2@${d} … mailbox${count}@${d}`;
}

export function CreateOrderForm() {
  const router = useRouter();
  // One key per form instance: double-clicks and resubmits return the same order.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [domain, setDomain] = useState("");
  const [count, setCount] = useState("5");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiErrorInfo | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    const response = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({
        domain: form.get("domain"),
        provider: form.get("provider"),
        mailboxCount: form.get("mailboxCount"),
      }),
    });
    if (!response.ok) {
      setError(await readApiError(response));
      setBusy(false);
      return;
    }
    const { order } = (await response.json()) as { order: { id: string } };
    router.push(`/orders/${order.id}`);
  }

  return (
    <form className="stack" onSubmit={onSubmit}>
      <ErrorAlert error={error} />
      <label className="field">
        <span>Domain</span>
        <input
          name="domain"
          placeholder="acme.com"
          value={domain}
          onChange={(e) => setDomain(e.target.value)}
          autoComplete="off"
          required
        />
        <span className="hint">The domain you own; mailboxes are created on it.</span>
      </label>

      <div className="field">
        <span>Provider</span>
        <div className="choice-grid">
          {PROVIDERS.map((provider) => (
            <label key={provider} className="choice">
              <input type="radio" name="provider" value={provider} defaultChecked={provider === "google"} />
              <ProviderLogo provider={provider} />
              <span>
                <span className="choice-title">{PROVIDER_LABELS[provider]}</span>
                <br />
                <span className="choice-sub">{PROVIDER_SUBTITLES[provider]}</span>
              </span>
            </label>
          ))}
        </div>
      </div>

      <label className="field">
        <span>Number of mailboxes</span>
        <input
          name="mailboxCount"
          type="number"
          min={1}
          max={50}
          value={count}
          onChange={(e) => setCount(e.target.value)}
          required
        />
        <span className="hint">Between 1 and 50.</span>
      </label>

      <div className="address-preview">
        <div className="muted small">Mailboxes to be created</div>
        <div className="mono">{previewAddresses(domain, Number(count))}</div>
      </div>

      <button type="submit" className="block" disabled={busy}>
        {busy ? "Placing order…" : "Place order"}
      </button>
    </form>
  );
}
