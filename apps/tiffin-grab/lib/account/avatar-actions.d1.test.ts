import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { seedRows } from "@/lib/deliveries/__tests__/calendar-fixture";

let current: unknown = null;
vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => current }));
// avatar-actions.ts as the flip will see it: its three PG imports swapped for their D1 names.
vi.mock("@/lib/account/customer", () => import("./customer.d1"));
vi.mock("@/lib/services/users.service", async () => ({ usersService: (await import("@/lib/wire/users.d1")).usersService }));
vi.mock("@/lib/files", async () => {
  const f = await import("@/lib/files/files.d1");
  const { db } = await import("@/db/d1/client");
  const storage = new (await import("@foundry/storage")).MemoryStorageProvider();
  return { filesService: () => f.staticFilesD1(db, storage), securedFilesService: () => f.securedFilesD1(db, storage) };
});
vi.mock("@/lib/account/revalidate", () => ({ revalidateAccount: () => undefined }));

import { removeMyAvatar, updateMyAvatar } from "./avatar-actions";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); bindDbForTests(h.db); });
afterAll(async () => { bindDbForTests(null); await h.close(); });

const png = () => {
  const f = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], "me.png", { type: "image/png" });
  const fd = new FormData();
  fd.set("file", f);
  return fd;
};

describe("avatar actions on D1", () => {
  it("refuses a signed-out caller, stores a PNG for the signed-in user and clears it again", async () => {
    const a = await seedRows(h.db, [{ date: "2030-08-05" }]);
    const uid = a.order.userId!;
    current = null;
    expect(await updateMyAvatar(png())).toEqual({ ok: false, error: "Not signed in" });
    current = { user: { id: uid, role: "user", platformRole: null }, session: { activeOrganizationId: a.org.id } };
    const res = await updateMyAvatar(png());
    expect(res.ok).toBe(true);
    const [row] = await h.db.select().from(s.users).where(eq(s.users.id, uid));
    expect(row!.image).toBe((res as { url: string }).url);
    expect(await removeMyAvatar()).toEqual({ ok: true });
    expect((await h.db.select().from(s.users).where(eq(s.users.id, uid)))[0]!.image).toBeNull();
  });
});
