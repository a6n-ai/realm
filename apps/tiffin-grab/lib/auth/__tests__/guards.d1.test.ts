import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { seedOrder } from "@/db/d1/spike/seed";
import * as s from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";

let current: unknown = null;
vi.mock("../session.d1", () => ({ getSession: async () => current }));

import { requirePermission, can } from "../guards.d1";
import { staffAction } from "@/lib/actions/staff-action.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const sessionFor = (user: { id: string }, orgId: string | null, role = "member") => ({ user: { id: user.id, role, platformRole: null }, session: { activeOrganizationId: orgId } });

describe("guards and staffAction on D1", () => {
  it("lets a member with the permission through and refuses everyone else", async () => {
    const { org, user } = await seedOrder(h.db);
    await h.db.update(s.users).set({ role: "member" } as never).where((await import("drizzle-orm")).eq(s.users.id, user.id));
    await h.db.insert(s.member).values({ organizationId: org.id, userId: user.id, role: "admin" } as never);

    current = sessionFor(user, org.id);
    expect(await can({ order: ["read"] })).toBe(true);
    await requirePermission({ order: ["read"] });

    const stranger = (await seedOrder(h.db)).user;
    current = sessionFor(stranger, org.id);
    expect(await can({ order: ["read"] })).toBe(false);
    await expect(requirePermission({ order: ["read"] })).rejects.toThrow();

    current = null;
    await expect(requirePermission({ order: ["read"] })).rejects.toThrow();
  });

  it("staffAction runs the body for a permitted caller and reports a denial as a result", async () => {
    const { org, user } = await seedOrder(h.db);
    await h.db.insert(s.member).values({ organizationId: org.id, userId: user.id, role: "admin" } as never);
    current = sessionFor(user, org.id);
    const ok = await staffAction({ guard: { order: ["read"] } }, async () => ({ n: 1 }));
    expect(ok).toMatchObject({ ok: true });
    current = sessionFor((await seedOrder(h.db)).user, org.id);
    const denied = await staffAction({ guard: { order: ["read"] } }, async () => ({ n: 1 }));
    expect("ok" in denied).toBe(false);
  });
});
