import { describe, expect, it } from "vitest";
import { mailboxAddresses } from "@/src/domain/types";

describe("mailboxAddresses", () => {
  it("generates mailbox1..N at the domain", () => {
    expect(mailboxAddresses("acme.com", 3)).toEqual([
      "mailbox1@acme.com",
      "mailbox2@acme.com",
      "mailbox3@acme.com",
    ]);
  });

  it("handles the 1 and 50 bounds", () => {
    expect(mailboxAddresses("a.io", 1)).toEqual(["mailbox1@a.io"]);
    expect(mailboxAddresses("a.io", 50)).toHaveLength(50);
    expect(mailboxAddresses("a.io", 50).at(-1)).toBe("mailbox50@a.io");
  });
});
