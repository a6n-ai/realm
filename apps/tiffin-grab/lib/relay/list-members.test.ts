import { describe, expect, it } from "vitest";
import { fakeRelay } from "./__tests__/fake-relay";
import { importPeople, relayPhone, toMember } from "./list-members.pure";

describe("relayPhone", () => {
  it("reads a bare Canadian number as +1 and leaves out what it can't place", () => {
    expect(["(647) 555-0123", "1 647 555 0123", "+91 98765 43210", "555-0123", "98765 43210", null].map(relayPhone)).toEqual([
      "+16475550123", "+16475550123", "+919876543210", undefined, "+19876543210", undefined,
    ]);
  });
});

describe("toMember", () => {
  it("keeps a good email when the phone is bad, and a phone alone carries no yes to email", () => {
    expect(toMember({ email: " Ann@X.test ", phone: "12", name: "Ann  Van Lee" }, 5)).toEqual({ email: "ann@x.test", consentAt: 5, firstName: "Ann", lastName: "Van Lee" });
    expect(toMember({ email: "nope", phone: "6475550123", name: "" }, 5)).toEqual({ phone: "+16475550123" });
    expect(toMember({ email: "nope", phone: null }, 5)).toBeNull();
  });

  it("never sends a date in the future or a name Relay would refuse", () => {
    const m = toMember({ email: "a@x.test", name: `${"x".repeat(200)} ${"y".repeat(200)}` }, 100, 50)!;
    expect([m.consentAt, m.firstName!.length, m.lastName!.length]).toEqual([50, 80, 80]);
  });
});

describe("importPeople", () => {
  it("still adds someone by email when their phone belongs to another person", async () => {
    const relay = fakeRelay();
    const { id } = await relay.client.createSegment({ name: "L", consentSource: "purchase" });
    const row = (email: string, phone?: string) => ({ email, phone, consentAt: 1 });
    expect(await importPeople(relay.client, id, [row("a@x.test", "+16475550123"), row("b@x.test", "+16475550123")])).toEqual({ added: 2, suppressed: 0, conflicts: 0 });
    expect(relay.emails(id)).toEqual(["a@x.test", "b@x.test"]);
  });

  it("sends at most 1,000 rows a call", async () => {
    const sizes: number[] = [];
    const importMembers = async (_: string, rows: unknown[]) => {
      sizes.push(rows.length);
      return { added: rows.length, existing: 0, suppressed: 0, conflicts: 0 };
    };
    const rows = Array.from({ length: 2001 }, (_, i) => ({ email: `p${i}@x.test` }));
    expect((await importPeople({ importMembers }, "l", rows)).added).toBe(2001);
    expect(sizes).toEqual([1000, 1000, 1]);
  });
});
