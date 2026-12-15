import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { addressScopeFor, createValidatedAddressServiceD1 } from "../addresses.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let zone: string;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  const [z] = await h.db.insert(s.deliveryZones).values({ name: "Test zone", postalPrefixes: ["T2T"], active: true } as never).returning();
  zone = z!.id;
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

describe("addresses.service.d1", () => {
  it("normalizes Canadian postal codes on create/update and rejects invalid ones", async () => {
    const { user, org } = await seedOrder(h.db, "active");
    const scope = await addressScopeFor(h.db, user.id, org.id);
    const svc = createValidatedAddressServiceD1(h.db, { zoneFor: async () => zone });
    const created = await svc.create(scope, { addressLine: "1 Main", city: "Calgary", postalCode: "t2t2t2" });
    expect(created.postalCode).toBe("T2T 2T2");
    const updated = await svc.update(scope, created.id, { addressLine: "2 Main", city: "Calgary", postalCode: "m5v2t6" });
    expect(updated.postalCode).toBe("M5V 2T6");
    await expect((async () => svc.create(scope, { addressLine: "3 Main", city: "Calgary", postalCode: "M5V" }))()).rejects.toThrow(/full postal code/i);
    await expect(addressScopeFor(h.db, "usr_missing")).rejects.toThrow("User not found");
  });
});
