import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import type { FacetDef } from "@foundry/design-system";
import { filterRecommendations, recordFilterUse } from "../filter-usage.service.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

const spec: FacetDef[] = [
  { kind: "pills", field: "status", label: "Status", options: [{ value: "active", label: "Active" }] },
  { kind: "multi", field: "owner", label: "Owner", options: [] },
];

describe("filter-usage.service.d1", () => {
  it("records staff filters, returns personal then org recommendations, and ignores customers", async () => {
    const { org, user: cust } = await seedOrder(h.db, "active");
    const [s1] = await h.db.insert(s.users).values({ email: `s1-${org.id}@example.com`, role: "admin", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
    const [s2] = await h.db.insert(s.users).values({ email: `s2-${org.id}@example.com`, role: "member", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();

    await recordFilterUse(h.db, { userId: cust.id, organizationId: org.id }, "/dashboard/orders", "status=active", ["status"]);
    expect(await filterRecommendations(h.db, { userId: cust.id, organizationId: org.id }, "/dashboard/orders", spec)).toEqual([]);

    await recordFilterUse(h.db, { userId: s1!.id, organizationId: org.id }, "/dashboard/orders", `status=active&owner=${s1!.id}`, ["status", "owner"]);
    const mine = await filterRecommendations(h.db, { userId: s1!.id, organizationId: org.id }, "/dashboard/orders", spec);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.params.owner).toBe(s1!.id);

    const orgFallback = await filterRecommendations(h.db, { userId: s2!.id, organizationId: org.id }, "/dashboard/orders", spec);
    expect(orgFallback).toHaveLength(1);
    expect(orgFallback[0]!.params.owner).toBe(s2!.id);
  });
});
