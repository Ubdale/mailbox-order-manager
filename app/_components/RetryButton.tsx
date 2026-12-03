"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { readApiError } from "./apiClient";
import { RetryIcon } from "./icons";

export function RetryButton({ orderId, size = "normal" }: { orderId: string; size?: "normal" | "small" }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function retry() {
    setBusy(true);
    setError(null);
    const response = await fetch(`/api/orders/${orderId}/retry`, { method: "POST" });
    if (!response.ok) {
      setError((await readApiError(response)).message);
    }
    setBusy(false);
    router.refresh();
  }

  return (
    <span>
      <button type="button" className={size === "small" ? "small" : undefined} onClick={retry} disabled={busy}>
        <RetryIcon />
        {busy ? "Retrying…" : "Retry"}
      </button>
      {error && <span className="error-text"> {error}</span>}
    </span>
  );
}
