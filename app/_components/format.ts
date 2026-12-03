import type { Provider } from "@/src/domain/types";

/** Deterministic (server and client agree) UTC timestamp, e.g. "2026-12-03 14:05 UTC". */
export function formatDate(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}

export const PROVIDER_LABELS: Record<Provider, string> = {
  google: "Google Workspace",
  microsoft: "Microsoft 365",
};
