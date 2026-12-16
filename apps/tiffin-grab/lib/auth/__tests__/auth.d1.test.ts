import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { bindDbForTests } from "@/db/d1/client";
import { createAuthD1 } from "../index.d1";
import { betterAuthPassword } from "../password";

let h: Awaited<ReturnType<typeof openD1>>;
let auth: ReturnType<typeof createAuthD1>;
beforeAll(async () => {
  h = await openD1();
  bindDbForTests(h.db);
  auth = createAuthD1(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const seed = async (email: string, over: Record<string, unknown> = {}) => {
  const [u] = await h.db.insert(s.users).values({ email, name: "Ana", emailVerified: true, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date(), ...over } as never).returning();
  await h.db.insert(s.account).values({ userId: u!.id, accountId: u!.id, providerId: "credential", password: await betterAuthPassword.hash("correct horse battery") } as never);
  return u!;
};

describe("Better Auth on D1", () => {
  it("signs an active, verified customer in and stores the session in D1", async () => {
    const u = await seed("ana@example.com");
    const res = await auth.api.signInEmail({ body: { email: "ana@example.com", password: "correct horse battery" } });
    expect(res.user.id).toBe(u.id);
    const rows = await h.db.select().from(s.session).where(eq(s.session.userId, u.id));
    expect(rows).toHaveLength(1);
    expect(u.id).toMatch(/^usr_/);
  });

  it("refuses a wrong password and a suspended account", async () => {
    await seed("bob@example.com", { status: "suspended" });
    await expect(auth.api.signInEmail({ body: { email: "bob@example.com", password: "correct horse battery" } })).rejects.toThrow();
    await seed("cy@example.com");
    await expect(auth.api.signInEmail({ body: { email: "cy@example.com", password: "wrong password here" } })).rejects.toThrow();
    const [b] = await h.db.select().from(s.users).where(eq(s.users.email, "bob@example.com"));
    expect(await h.db.select().from(s.session).where(eq(s.session.userId, b!.id))).toHaveLength(0);
  });

  it("writes login audit rows", async () => {
    const rows = await h.db.select().from(s.auditLog).where(eq(s.auditLog.operation, "login"));
    expect(rows.length).toBeGreaterThan(0);
  });
});
