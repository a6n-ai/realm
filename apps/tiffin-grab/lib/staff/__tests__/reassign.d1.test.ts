import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ForbiddenError, ValidationError } from "@foundry/commons";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { assertReassignAllowed, canReassign, resolveAssignableOwner } from "../reassign.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let seq = 0;
const k = () => `${Date.now().toString(36)}_${(seq += 1)}`;

describe("reassign.d1", () => {
  it("canReassign and assertReassignAllowed reflect the caller-supplied permission boolean", () => {
    expect(canReassign(true)).toBe(true);
    expect(canReassign(false)).toBe(false);
    expect(() => assertReassignAllowed(true)).not.toThrow();
    expect(() => assertReassignAllowed(false)).toThrow(ForbiddenError);
    expect(() => assertReassignAllowed(false)).toThrow("Reassignment is not enabled for this account");
  });

  it("resolveAssignableOwner accepts eligible staff within visible and rejects customers, system, inactive, and out-of-scope staff", async () => {
    const [def] = await h.db.insert(s.organization).values({ name: "Default", clientCode: "TG", isDefaultLocation: true } as never).returning();
    const [other] = await h.db.insert(s.organization).values({ name: "Other", clientCode: `o_${k()}` } as never).returning();

    const insertUser = async (name: string | null, extra: Record<string, unknown> = {}) => {
      const [u] = await h.db.insert(s.users).values({
        name,
        email: `ra_${k()}@example.com`,
        role: "admin",
        status: "active",
        isSystem: false,
        bauthCreatedAt: new Date(),
        bauthUpdatedAt: new Date(),
        ...extra,
      } as never).returning();
      return u!;
    };

    const defStaff = await insertUser("Def Staff");
    const otherStaff = await insertUser(null, { role: "member" });
    const customer = await insertUser("Cust", { role: "user" });
    const sys = await insertUser("Sys", { isSystem: true });
    const inactive = await insertUser("Gone", { status: "inactive" });

    await h.db.insert(s.member).values([
      { organizationId: def!.id, userId: defStaff.id, role: "admin" },
      { organizationId: other!.id, userId: otherStaff.id, role: "member" },
    ] as never);

    expect(await resolveAssignableOwner(h.db, defStaff.id, [def!.id], null)).toEqual({ id: defStaff.id, name: "Def Staff" });
    expect(await resolveAssignableOwner(h.db, defStaff.id, "all", null)).toEqual({ id: defStaff.id, name: "Def Staff" });
    expect(await resolveAssignableOwner(h.db, otherStaff.id, [other!.id], other!.id)).toEqual({ id: otherStaff.id, name: "Staff" });

    await expect(resolveAssignableOwner(h.db, otherStaff.id, [def!.id], null)).rejects.toThrow(ValidationError);
    await expect(resolveAssignableOwner(h.db, defStaff.id, [other!.id], null)).rejects.toThrow("Unknown or ineligible owner");
    await expect(resolveAssignableOwner(h.db, defStaff.id, [], null)).rejects.toThrow("Unknown or ineligible owner");
    await expect(resolveAssignableOwner(h.db, customer.id, "all", null)).rejects.toThrow("Unknown or ineligible owner");
    await expect(resolveAssignableOwner(h.db, sys.id, "all", null)).rejects.toThrow("Unknown or ineligible owner");
    await expect(resolveAssignableOwner(h.db, inactive.id, "all", null)).rejects.toThrow("Unknown or ineligible owner");
    await expect(resolveAssignableOwner(h.db, "usr_missing", "all", null)).rejects.toThrow("Unknown or ineligible owner");
  });
});
