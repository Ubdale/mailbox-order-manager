import { describe, expect, it } from "vitest";
import { assertTransition, canTransition } from "@/src/domain/orderStateMachine";
import { ORDER_STATUSES, SYSTEM_ACTOR, type Actor, type OrderStatus } from "@/src/domain/types";
import { ForbiddenError, InvalidTransitionError } from "@/src/errors";

const admin: Actor = { kind: "user", userId: "admin-1", role: "admin" };
const customer: Actor = { kind: "user", userId: "cust-1", role: "customer" };

const actors: ReadonlyArray<readonly [string, Actor]> = [
  ["system", SYSTEM_ACTOR],
  ["admin", admin],
  ["customer", customer],
];

/** Expected outcome for every (from, to) pair: who may do it, or undefined if invalid. */
const allowed: Partial<Record<`${OrderStatus}->${OrderStatus}`, string>> = {
  "PENDING->PROVISIONING": "system",
  "PROVISIONING->ACTIVE": "system",
  "PROVISIONING->FAILED": "system",
  "FAILED->PENDING": "admin",
};

const pairs = ORDER_STATUSES.flatMap((from) => ORDER_STATUSES.map((to) => [from, to] as const));

describe("orderStateMachine", () => {
  describe.each(actors)("as %s", (actorName, actor) => {
    it.each(pairs)("%s -> %s", (from, to) => {
      const permittedActor = allowed[`${from}->${to}`];

      if (permittedActor === undefined) {
        expect(() => assertTransition(from, to, actor)).toThrow(InvalidTransitionError);
        expect(canTransition(from, to, actor)).toBe(false);
      } else if (permittedActor === actorName) {
        expect(assertTransition(from, to, actor)).toBe(to);
        expect(canTransition(from, to, actor)).toBe(true);
      } else {
        expect(() => assertTransition(from, to, actor)).toThrow(ForbiddenError);
        expect(canTransition(from, to, actor)).toBe(false);
      }
    });
  });

  it("allows exactly the four transitions from the spec", () => {
    const anyActorAllowed = pairs.filter(([from, to]) =>
      actors.some(([, actor]) => canTransition(from, to, actor)),
    );
    expect(anyActorAllowed).toEqual([
      ["PENDING", "PROVISIONING"],
      ["PROVISIONING", "ACTIVE"],
      ["PROVISIONING", "FAILED"],
      ["FAILED", "PENDING"],
    ]);
  });

  it("reports invalid before forbidden, with from/to details", () => {
    try {
      assertTransition("ACTIVE", "PENDING", customer);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(InvalidTransitionError);
      expect((err as InvalidTransitionError).details).toEqual({ from: "ACTIVE", to: "PENDING" });
    }
  });
});
