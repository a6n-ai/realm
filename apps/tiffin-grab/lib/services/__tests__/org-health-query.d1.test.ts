import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { loadOrgHealthRows } from "../org-health-query.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("org-health-query.d1", () => {
  it("loads members and custom roles only for visible orgs and fails closed on empty scope", async () => {
    const a = await seedOrder(h.db, "active");
    const b = await seedOrder(h.db, "active");
    await h.db.insert(s.member).values([
      { organizationId: a.org.id, userId: a.user.id, role: "owner" },
      { organizationId: b.org.id, userId: b.user.id, role: "admin" },
    ] as never);
    await h.db.insert(s.organizationRole).values([
      { organizationId: a.org.id, role: "dispatcher", permission: "{}" },
      { organizationId: b.org.id, role: "kitchen", permission: "{}" },
    ] as never);

    expect(await loadOrgHealthRows(h.db, [], [a.org.id, b.org.id])).toEqual({ members: [], customRoles: [] });
    const scoped = await loadOrgHealthRows(h.db, [a.org.id], [a.org.id, b.org.id]);
    expect(scoped.members).toEqual([{ organizationId: a.org.id, role: "owner" }]);
    expect(scoped.customRoles).toEqual([{ organizationId: a.org.id, role: "dispatcher" }]);

    const all = await loadOrgHealthRows(h.db, "all", [a.org.id, b.org.id]);
    expect(all.members).toHaveLength(2);
    expect(all.customRoles).toHaveLength(2);
  });
});
