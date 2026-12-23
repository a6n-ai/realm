import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { getOrgAccessMatrix } from "../org-access-matrix.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("org-access-matrix.d1", () => {
  it("resolves built-in and custom roles, flags unresolved roles, and fails closed outside visible", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    await h.db.insert(s.organizationRole).values({ organizationId: a.org.id, role: "custom_ops", permission: JSON.stringify({ order: ["read"] }) } as never);
    const [m1] = await h.db.insert(s.member).values({ organizationId: a.org.id, userId: a.user.id, role: "custom_ops" } as never).returning();
    const [m2] = await h.db.insert(s.member).values({ organizationId: a.org.id, userId: b.user.id, role: "deleted_role" } as never).returning();
    await h.db.insert(s.users).values({ email: `sa-${a.org.id}@example.com`, name: "Super", platformRole: "super_admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never);

    await expect(getOrgAccessMatrix(h.db, [], a.org.id)).rejects.toThrow("Organization not found");
    await expect(getOrgAccessMatrix(h.db, [b.org.id], a.org.id)).rejects.toThrow("Organization not found");

    const matrix = await getOrgAccessMatrix(h.db, [a.org.id], a.org.id);
    expect(matrix.rows.find((r) => r.id === m1!.id)!.roles).toEqual(["custom_ops"]);
    expect(matrix.noRole).toEqual([m2!.id]);
    expect(matrix.platformAdmins.some((p) => p.name === "Super")).toBe(true);
  });
});
