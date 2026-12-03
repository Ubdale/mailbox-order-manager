// Domain types are independent of Prisma. Repositories map DB rows to these.

export const ORDER_STATUSES = ["PENDING", "PROVISIONING", "ACTIVE", "FAILED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ROLES = ["customer", "admin"] as const;
export type Role = (typeof ROLES)[number];

/** Who is performing an action: a logged-in user, or the background worker. */
export type Actor =
  | { readonly kind: "user"; readonly userId: string; readonly role: Role }
  | { readonly kind: "system" };

export const SYSTEM_ACTOR: Actor = Object.freeze({ kind: "system" });
