import { ForbiddenError, InvalidTransitionError } from "@/src/errors";
import type { Actor, OrderStatus } from "./types";

/** Who may perform a transition. */
type Permission = "system" | "admin";

/**
 * The only allowed status transitions, and who may perform each one.
 * Anything not listed here is invalid.
 */
const TRANSITIONS: Readonly<
  Record<OrderStatus, Readonly<Partial<Record<OrderStatus, Permission>>>>
> = {
  PENDING: { PROVISIONING: "system" },
  PROVISIONING: { ACTIVE: "system", FAILED: "system" },
  ACTIVE: {},
  FAILED: { PENDING: "admin" }, // admin retry
};

function isPermitted(permission: Permission, actor: Actor): boolean {
  switch (permission) {
    case "system":
      return actor.kind === "system";
    case "admin":
      return actor.kind === "user" && actor.role === "admin";
  }
}

/**
 * Pure check of a status change. Returns the new status, or throws
 * InvalidTransitionError (not in the table) or ForbiddenError (actor not allowed).
 */
export function assertTransition(from: OrderStatus, to: OrderStatus, actor: Actor): OrderStatus {
  const permission = TRANSITIONS[from][to];
  if (permission === undefined) {
    throw new InvalidTransitionError(`Cannot change order status from ${from} to ${to}`, {
      from,
      to,
    });
  }
  if (!isPermitted(permission, actor)) {
    throw new ForbiddenError(`You are not allowed to change order status from ${from} to ${to}`, {
      from,
      to,
    });
  }
  return to;
}

/** Non-throwing variant, e.g. for deciding whether to show the retry button. */
export function canTransition(from: OrderStatus, to: OrderStatus, actor: Actor): boolean {
  const permission = TRANSITIONS[from][to];
  return permission !== undefined && isPermitted(permission, actor);
}
