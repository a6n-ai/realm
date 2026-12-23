import { afterAll, beforeAll, describe, expect, it } from "vitest";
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

describe("sign-in with more than one linked account", () => {
  it("finds a user who has a Google account and a password", async () => {
    const [u] = await h.db.insert(s.users).values({ email: "dual@example.com", name: "Dual", emailVerified: true, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
    await h.db.insert(s.account).values({ userId: u!.id, accountId: "g-1", providerId: "google" } as never);
    await h.db.insert(s.account).values({ userId: u!.id, accountId: u!.id, providerId: "credential", password: await betterAuthPassword.hash("correct horse battery") } as never);
    const res = await auth.api.signInEmail({ body: { email: "dual@example.com", password: "correct horse battery" } });
    expect(res.user.id).toBe(u!.id);
  });
});
