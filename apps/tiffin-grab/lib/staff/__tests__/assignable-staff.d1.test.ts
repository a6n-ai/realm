import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { listAssignableStaff } from "../assignable-staff.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h?.close(); });

let seq = 0;
const k = () => `${Date.now().toString(36)}_${(seq += 1)}`;

const mkOrg = async (name: string, opts: { isDefaultLocation?: boolean; clientCode?: string } = {}) => {
  const [org] = await h.db.insert(s.organization).values({
    name,
    clientCode: opts.clientCode ?? `c_${k()}`,
    isDefaultLocation: opts.isDefaultLocation ?? false,
  } as never).returning();
  return org!;
};

const mkUser = async (name: string | null, opts: { role?: "admin" | "member" | "user"; status?: "active" | "inactive" | "suspended" | "deleted"; isSystem?: boolean } = {}) => {
  const [u] = await h.db.insert(s.users).values({
    name,
    email: `staff_${k()}@example.com`,
    role: opts.role ?? "admin",
    status: opts.status ?? "active",
    isSystem: opts.isSystem ?? false,
    bauthCreatedAt: new Date(),
    bauthUpdatedAt: new Date(),
  } as never).returning();
  return u!;
};

describe("listAssignableStaff", () => {
  it("scopes default client vs other clients, excludes customers/system/inactive/other-client invites, and fails closed on empty visible", async () => {
    const def = await mkOrg("Default", { isDefaultLocation: true, clientCode: "TG" });
    const other = await mkOrg("Other");

    const untied = await mkUser("Alice", { role: "member" });
    const inDef = await mkUser("Bob", { role: "admin" });
    const inOther = await mkUser("Cara", { role: "admin" });
    const noName = await mkUser(null, { role: "member" });
    const invitedOther = await mkUser("Dan", { role: "admin" });
    await mkUser("Customer", { role: "user" });
    await mkUser("Bot", { role: "admin", isSystem: true });
    await mkUser("Suspended", { role: "admin", status: "suspended" });

    await h.db.insert(s.member).values([
      { organizationId: def.id, userId: inDef.id, role: "admin" },
      { organizationId: other.id, userId: inOther.id, role: "admin" },
      { organizationId: other.id, userId: noName.id, role: "member" },
    ] as never);
    await h.db.insert(s.invitation).values({
      organizationId: other.id,
      email: invitedOther.email,
      status: "pending",
      expiresAt: new Date(Date.now() + 86_400_000),
    } as never);

    expect(await listAssignableStaff(h.db, [], null)).toEqual([]);

    const defList = await listAssignableStaff(h.db, [def.id], null);
    expect(defList).toEqual([
      { publicId: untied.id, name: "Alice" },
      { publicId: inDef.id, name: "Bob" },
    ]);

    const allList = await listAssignableStaff(h.db, "all", null);
    expect(allList).toEqual(defList);

    const otherList = await listAssignableStaff(h.db, [other.id], other.id);
    expect(otherList.map((r) => r.publicId).sort()).toEqual([inOther.id, noName.id].sort());
    expect(otherList.find((r) => r.publicId === noName.id)?.name).toBe("Staff");

    // A super admin sees both clients: the list follows the record's client, so an owner can always open it.
    expect((await listAssignableStaff(h.db, [def.id, other.id], other.id)).map((r) => r.publicId).sort()).toEqual([inOther.id, noName.id].sort());
    expect(await listAssignableStaff(h.db, [def.id, other.id], def.id)).toEqual(defList);
    expect(await listAssignableStaff(h.db, [def.id], other.id)).toEqual([]);
  });
});
