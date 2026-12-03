"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ErrorAlert, readApiError, type ApiErrorInfo } from "../../_components/apiClient";

export function CreateOrderForm() {
  const router = useRouter();
  // One key per form instance: double-clicks and resubmits return the same order.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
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
      <label>
        Domain
        <input name="domain" placeholder="example.com" required />
      </label>
      <label>
        Provider
        <select name="provider" defaultValue="google">
          <option value="google">Google Workspace</option>
          <option value="microsoft">Microsoft 365</option>
        </select>
      </label>
      <label>
        Number of mailboxes (1–50)
        <input name="mailboxCount" type="number" min={1} max={50} defaultValue={5} required />
      </label>
      <p className="muted">Addresses are generated as mailbox1@domain … mailboxN@domain.</p>
      <button type="submit" disabled={busy}>
        {busy ? "Placing order…" : "Place order"}
      </button>
    </form>
  );
}
