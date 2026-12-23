import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { validateAccessKeyD1 } from "@/lib/files/files.d1";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));

import { attachmentLinks, withAttachmentViews } from "./attachments.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const sessionFor = (userId: string, role: string, orgId: string | null) => ({ user: { id: userId, role, platformRole: null }, session: { activeOrganizationId: orgId } });
const file = { path: "tickets/t1/abc/orig-a.png", thumbPath: "tickets/t1/abc/thumb-a.png", name: "a.png" };

describe("attachment links", () => {
  it("gives a customer a key per file and staff one folder key, and refuses files outside the checked folder", async () => {
    const a = await seedRows(h.db, [{ date: "2030-08-05" }]);
    current = sessionFor(a.order.userId!, "user", a.org.id);
    const own = (await attachmentLinks("tickets/t1", [file]))(file)!;
    const ak = new URL(own.href, "https://x.test").searchParams.get("ak")!;
    expect((await validateAccessKeyD1(h.db, ak, file.path)).ok).toBe(true);
    expect((await validateAccessKeyD1(h.db, ak, "tickets/t2/abc/orig-a.png")).ok).toBe(false);
    const other = { path: "tickets/t2/abc/orig-b.png", name: "b.png" };
    expect((await attachmentLinks("tickets/t1", [other]))(other)).toBeNull();

    // files permissions belong to the default client: no client is default for the customer above
    await h.db.update(s.organization).set({ isDefaultLocation: false } as never);
    // staff of the default client
    const b = await seedRows(h.db, [{ date: "2030-03-01" }]);
    await h.db.update(s.organization).set({ isDefaultLocation: true } as never).where(eq(s.organization.id, b.org.id));
    const staffId = (await seedRows(h.db, [{ date: "2030-03-01" }])).order.userId!;
    await h.db.update(s.users).set({ role: "member" } as never).where(eq(s.users.id, staffId));
    await h.db.insert(s.member).values({ organizationId: b.org.id, userId: staffId, role: "owner" } as never);
    current = sessionFor(staffId, "member", b.org.id);
    const [msg] = await withAttachmentViews([{ attachments: [file] }], "tickets/t1");
    const folderKey = new URL(msg!.attachments![0]!.href, "https://x.test").searchParams.get("ak")!;
    expect((await validateAccessKeyD1(h.db, folderKey, "tickets/t1/other/x.png")).ok).toBe(true);
  });
});
