import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";
import { linkCapture } from "../link-capture";
import { notifyNewLoginIfNewDevice, notifyPasswordChanged, sendAuthOtp, sendInviteLinkEmail, sendVerification } from "../security-events.d1";

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  process.env.BETTER_AUTH_SECRET = "test-secret-".repeat(4);
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });

const k = Math.random().toString(36).slice(2, 7);
const outbox = (email: string) => h.db.select().from(s.relayOutbox).where(eq(s.relayOutbox.recipientEmail, email));

describe("auth emails on D1", () => {
  it("a sign-in code is queued to the address with the code and its magic token, once per code", async () => {
    const email = `otp${k}@example.com`;
    await sendAuthOtp(h.db, email, "123456", "sign-in", "1.1.1.1");
    await sendAuthOtp(h.db, email, "123456", "sign-in", "1.1.1.1");
    const rows = await outbox(email);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ event: "email_otp_verification", recipientId: null, stream: "transactional", status: "pending" });
    const vars = (rows[0]!.payload as { vars: { otp: string; magicToken: string } }).vars;
    expect(vars.otp).toBe("123456");
    expect(vars.magicToken).toBeTruthy();
    await sendAuthOtp(h.db, email, "654321", "sign-in", "1.1.1.1");
    expect(await outbox(email)).toHaveLength(2);
  });

  it("a password reset uses its own event", async () => {
    const email = `reset${k}@example.com`;
    await sendAuthOtp(h.db, email, "111111", "forget-password");
    expect((await outbox(email))[0]!.event).toBe("email_otp_password_reset");
  });

  it("over the per-address cap the code is dropped silently", async () => {
    const email = `cap${k}@example.com`;
    for (let i = 0; i < 8; i++) await sendAuthOtp(h.db, email, String(100000 + i), "sign-in", "2.2.2.2");
    expect((await outbox(email)).length).toBe(6);
  });

  it("verification link and invitations are queued; an invite link without metadata is refused; a captured link is not mailed", async () => {
    const email = `inv${k}@example.com`;
    await sendVerification(h.db, { email }, "https://x.test/v?t=1");
    await sendVerification(h.db, { email: null }, "https://x.test/v?t=2");
    await sendInviteLinkEmail(h.db, email, "https://x.test/i?t=1", { kind: "staff_invite", role: "admin" });
    await sendInviteLinkEmail(h.db, email, "https://x.test/i?t=2", { kind: "customer_invite" });
    await sendInviteLinkEmail(h.db, email, "https://x.test/i?t=3", { kind: "payment_reminder", payment: { amount: "$10", orderCode: "A1", customerName: "A", method: "etransfer", instructions: "", action: "" } });
    expect((await outbox(email)).map((r) => r.idempotencyKey.split(":")[0]).sort()).toEqual(["customer_invitation", "email_verification_link", "payment_reminder", "staff_invitation"]);
    await expect(sendInviteLinkEmail(h.db, email, "https://x.test/i?t=4", {})).rejects.toThrow("without invite metadata");
    const captured = { url: "" };
    await linkCapture.run(captured, () => sendInviteLinkEmail(h.db, email, "https://x.test/i?t=5", { kind: "customer_invite" }));
    expect(captured.url).toBe("https://x.test/i?t=5");
    expect((await outbox(email)).length).toBe(4);
  });

  it("a password change is queued each time (no dedupe key)", async () => {
    const email = `pw${k}@example.com`;
    await notifyPasswordChanged(h.db, email);
    await notifyPasswordChanged(h.db, email);
    await notifyPasswordChanged(h.db, null);
    expect(await outbox(email)).toHaveLength(2);
  });

  it("a sign-in alert goes out only for a new IP", async () => {
    const email = `login${k}@example.com`;
    const [u] = await h.db.insert(s.users).values({ email, bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
    const sess = (ip: string, i: number) => h.db.insert(s.session).values({ userId: u!.id, token: `t${k}${i}`, ipAddress: ip, expiresAt: new Date(Date.now() + 1e6) } as never);
    await sess("3.3.3.3", 1);
    await notifyNewLoginIfNewDevice(h.db, { userId: u!.id, email, ip: "3.3.3.3" });
    expect(await outbox(email)).toHaveLength(1); // the only session with this IP is the one just created: new device
    await sess("3.3.3.3", 2);
    await notifyNewLoginIfNewDevice(h.db, { userId: u!.id, email, ip: "3.3.3.3" });
    expect(await outbox(email)).toHaveLength(1);
    await notifyNewLoginIfNewDevice(h.db, { userId: u!.id, email, ip: null });
    expect(await outbox(email)).toHaveLength(1);
  });
});
