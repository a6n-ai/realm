import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { audienceOptions } from "../audience-options.d1";

let h: Awaited<ReturnType<typeof openD1>>;

beforeAll(async () => {
  h = await openD1();
});

afterAll(async () => {
  await h.close();
});

describe("audience-options.d1", () => {
  it("counts members per group newest first and leaves Relay contact lists empty", async () => {
    const a = await seedOrder(h.db);
    const b = await seedOrder(h.db);
    const [g1] = await h.db.insert(s.customerGroups).values({ name: "Older", filters: {} } as never).returning();
    const [g2] = await h.db.insert(s.customerGroups).values({ name: "Newer", filters: {} } as never).returning();
    await h.db.insert(s.customerGroupMembers).values([
      { groupId: g1!.id, userId: a.user.id },
      { groupId: g2!.id, userId: a.user.id },
      { groupId: g2!.id, userId: b.user.id },
    ] as never);

    const opts = await audienceOptions(h.db);
    expect(opts.lists).toEqual([]);
    expect(opts.groups).toEqual([
      { id: g2!.id, name: "Newer", size: 2 },
      { id: g1!.id, name: "Older", size: 1 },
    ]);
  });
});
