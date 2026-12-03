// Domain types are independent of Prisma. Repositories map DB rows to these.

export const ORDER_STATUSES = ["PENDING", "PROVISIONING", "ACTIVE", "FAILED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const MAILBOX_STATUSES = ["PENDING", "PROVISIONING", "ACTIVE", "FAILED"] as const;
export type MailboxStatus = (typeof MAILBOX_STATUSES)[number];

export const PROVIDERS = ["google", "microsoft"] as const;
export type Provider = (typeof PROVIDERS)[number];

export const ROLES = ["customer", "admin"] as const;
export type Role = (typeof ROLES)[number];

/** Who is performing an action: a logged-in user, or the background worker. */
export type Actor =
  | { readonly kind: "user"; readonly userId: string; readonly role: Role }
  | { readonly kind: "system" };

export const SYSTEM_ACTOR: Actor = Object.freeze({ kind: "system" });

export interface User {
  readonly id: string;
  readonly email: string;
  readonly role: Role;
}

/** Only for authentication; never leaves the service layer. */
export interface UserWithPasswordHash extends User {
  readonly passwordHash: string;
}

export interface Order {
  readonly id: string;
  readonly userId: string;
  readonly domain: string;
  readonly provider: Provider;
  readonly mailboxCount: number;
  readonly status: OrderStatus;
  readonly idempotencyKey: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface Mailbox {
  readonly id: string;
  readonly orderId: string;
  readonly address: string;
  readonly status: MailboxStatus;
  readonly lastError: string | null;
  readonly updatedAt: Date;
}

export interface AuditLogEntry {
  readonly id: string;
  readonly orderId: string;
  readonly actorType: Actor["kind"];
  readonly actorUserId: string | null;
  readonly actorEmail: string | null;
  readonly fromStatus: OrderStatus | null;
  readonly toStatus: OrderStatus;
  readonly createdAt: Date;
}

export interface PageRequest {
  readonly page: number; // 1-based
  readonly pageSize: number;
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}

/** mailbox1@domain … mailboxN@domain */
export function mailboxAddresses(domain: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => `mailbox${i + 1}@${domain}`);
}
