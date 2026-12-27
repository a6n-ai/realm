import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { OTP_TTL_SECONDS } from "@foundry/commons";
import { bindDbForTests } from "@/db/d1/client";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { renderRelayEmail } from "@/lib/relay/render.d1";
import { askForEmail, findLink, pendingStep, requestCode, submitCode, unlink } from "../linking.d1";

const WA = "CA.111";
const PHONE = "16475550142";
const ME = { waUserId: WA, phone: PHONE };
const EMAIL = "asha@example.com";
const HOUR = 60 * 60_000;
const T0 = 1_800_000_000_000;

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  process.env.BETTER_AUTH_SECRET = "test-secret-".repeat(4);
  h = await openD1();
  bindDbForTests(h.db);
});
afterAll(async () => { bindDbForTests(null); await h.close(); });
beforeEach(async () => {
  for (const t of [s.whatsappLinks, s.whatsappCodes, s.relayOutbox, s.otpThrottle, s.users]) await h.db.delete(t);
});

type UserRow = typeof s.users.$inferInsert;
async function account(o: Partial<UserRow> = {}): Promise<string> {
  const [row] = await h.db.insert(s.users).values({ email: EMAIL, name: "Asha", phone: `+${PHONE}`, role: "user", ...o }).returning({ id: s.users.id });
  return row!.id;
}
const mails = () => h.db.select().from(s.relayOutbox).orderBy(s.relayOutbox.createdAt, s.relayOutbox.id);
const codeOf = (row: { payload: unknown }) => (row.payload as { vars: { otp: string } }).vars.otp;
/** Requests a code and reads it from the one new mail. */
async function mailedCode(who: Parameters<typeof requestCode>[1] = ME, now = T0): Promise<string> {
  const before = new Set((await mails()).map((m) => m.id));
  await requestCode(h.db, who, now);
  const fresh = (await mails()).filter((m) => !before.has(m.id));
  expect(fresh).toHaveLength(1);
  return codeOf(fresh[0]!);
}
const wrongFor = (code: string) => (code === "000000" ? "111111" : "000000");
const links = () => h.db.select().from(s.whatsappLinks);

describe("asking for a code", () => {
  it("phone match alone links nothing", async () => {
    await account();
    await requestCode(h.db, ME, T0);
    expect(await findLink(h.db, WA)).toBeNull();
    const rows = await mails();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ recipientEmail: EMAIL, recipientId: null, stream: "transactional", status: "pending", payload: { event: "whatsapp_link_code" } });
    expect(codeOf(rows[0]!)).toMatch(/^\d{6}$/);
  });

  it("no account looks the same", async () => {
    await account({ phone: null });
    for (const who of [ME, { ...ME, waUserId: "CA.2", email: "nobody@example.com" }, { waUserId: "CA.3", phone: null }]) {
      await requestCode(h.db, who, T0);
      expect(await pendingStep(h.db, who.waUserId, T0)).toBe("code");
      for (let i = 0; i < 5; i++) expect(await submitCode(h.db, who, "123456", T0)).toBe("wrong");
      expect(await submitCode(h.db, who, "123456", T0)).toBe("expired");
    }
    expect(await mails()).toEqual([]);
  });

  it("a staff account never links", async () => {
    for (const role of ["member", "admin"] as const) {
      const id = await account({ role });
      const who = { ...ME, waUserId: `CA.${role}` };
      await requestCode(h.db, who, T0);
      await requestCode(h.db, { ...who, email: EMAIL }, T0);
      expect(await pendingStep(h.db, who.waUserId, T0)).toBe("code");
      expect(await submitCode(h.db, who, "123456", T0)).toBe("wrong");
      await h.db.delete(s.users).where(eq(s.users.id, id));
    }
    expect(await mails()).toEqual([]);
  });

  it("finds a phone however it was saved, but only when it is one customer's", async () => {
    for (const [i, phone] of ["+16475550142", "6475550142", "16475550142", "(647) 555-0142", "+1 647 555 0142"].entries()) {
      const id = await account({ phone });
      await mailedCode({ ...ME, waUserId: `CA.${i}` });
      await h.db.delete(s.users).where(eq(s.users.id, id));
    }
    const count = (await mails()).length;
    // +64 is New Zealand, not Toronto's 647.
    await account({ phone: "+6475550142" });
    await requestCode(h.db, { ...ME, waUserId: "CA.nz" }, T0);
    await h.db.delete(s.users);
    await account();
    await account({ email: "ravi@example.com", phone: "647-555-0142" });
    await requestCode(h.db, { ...ME, waUserId: "CA.two" }, T0);
    expect(await mails()).toHaveLength(count);
    // The address settles which one.
    await mailedCode({ ...ME, waUserId: "CA.two", email: " Ravi@Example.com " });
    expect((await mails()).at(-1)!.recipientEmail).toBe("ravi@example.com");
  });

  it("an address given wins over the phone", async () => {
    await account();
    await requestCode(h.db, { ...ME, email: "nobody@example.com" }, T0);
    expect(await mails()).toEqual([]);
  });

  it("asking again replaces the old code and its tries", async () => {
    await account();
    const first = await mailedCode();
    for (let i = 0; i < 4; i++) await submitCode(h.db, ME, wrongFor(first), T0);
    const second = await mailedCode();
    if (first !== second) expect(await submitCode(h.db, ME, first, T0)).toBe("wrong");
    expect(await submitCode(h.db, ME, second, T0)).toBe("linked");
  });

  it("waits for an email address when asked to", async () => {
    await account();
    const code = await mailedCode();
    await askForEmail(h.db, WA, T0);
    expect(await pendingStep(h.db, WA, T0)).toBe("email");
    expect(await submitCode(h.db, ME, code, T0)).toBe("expired");
    expect(await pendingStep(h.db, WA, T0 + OTP_TTL_SECONDS * 1000 + 1)).toBeNull();
    await requestCode(h.db, { ...ME, email: EMAIL }, T0);
    expect(await pendingStep(h.db, WA, T0)).toBe("code");
  });

  it("the code cannot sign in", async () => {
    await account();
    const code = await mailedCode();
    expect(await h.db.select().from(s.verification)).toEqual([]);
    const [mail] = await mails();
    expect((mail!.payload as { vars: object }).vars).not.toHaveProperty("magicToken");
    const { event, locale, vars } = mail!.payload as { event: string; locale: string; vars: Record<string, unknown> };
    const sent = await renderRelayEmail(h.db, { event, locale, vars, stream: "transactional" }, null);
    expect(sent).toMatchObject({ subject: "Your code to connect WhatsApp to TiffinGrab" });
    expect((sent as { html: string }).html).not.toMatch(/magic-link|\{\{/);
    // Nor is it kept anywhere but in the mail itself.
    expect(mail!.idempotencyKey).not.toContain(code);
    expect(JSON.stringify(await h.db.select().from(s.whatsappCodes))).not.toContain(code);
  });
});

describe("limits", () => {
  it("code requests are limited", async () => {
    await account();
    for (let i = 0; i < 4; i++) await requestCode(h.db, ME, T0);
    expect(await mails()).toHaveLength(3);
    // The account's own limit holds across WhatsApp users.
    for (const waUserId of ["CA.2", "CA.3"]) for (let i = 0; i < 3; i++) await requestCode(h.db, { ...ME, waUserId }, T0);
    expect(await mails()).toHaveLength(6);
    await requestCode(h.db, ME, T0 + HOUR + 1);
    expect(await mails()).toHaveLength(7);
  });

  it("a request over the limit leaves the code already sent as it was", async () => {
    await account();
    await mailedCode();
    await mailedCode();
    const code = await mailedCode();
    const [before] = await h.db.select().from(s.whatsappCodes);
    await requestCode(h.db, ME, T0 + 60_000);
    expect(await h.db.select().from(s.whatsappCodes)).toEqual([before]);
    expect(await submitCode(h.db, ME, code, T0 + 60_000)).toBe("linked");
  });

  it("over the account's limit the sent code keeps its tries too, so guesses stay bounded", async () => {
    await account();
    for (let i = 0; i < 5; i++) await requestCode(h.db, { ...ME, waUserId: `CA.x${i % 2}` }, T0);
    const code = await mailedCode();
    for (let i = 0; i < 3; i++) await submitCode(h.db, ME, wrongFor(code), T0);
    await requestCode(h.db, ME, T0);
    const [row] = await h.db.select().from(s.whatsappCodes).where(eq(s.whatsappCodes.waUserId, WA));
    expect(row!.attempts).toBe(3);
  });

  it("over the limit with no code waiting still looks like one was sent", async () => {
    await account();
    for (let i = 0; i < 3; i++) await requestCode(h.db, ME, T0);
    const later = T0 + OTP_TTL_SECONDS * 1000 + 1;
    expect(await pendingStep(h.db, WA, later)).toBeNull();
    await requestCode(h.db, ME, later);
    expect(await pendingStep(h.db, WA, later)).toBe("code");
    expect(await submitCode(h.db, ME, codeOf((await mails()).at(-1)!), later)).toBe("wrong");
  });

  it("asking for a second address ends the first code, limited account or unknown alike", async () => {
    await account({ email: "ravi@example.com", phone: null });
    for (let i = 0; i < 6; i++) await requestCode(h.db, { waUserId: `CA.x${i % 2}`, phone: null, email: "ravi@example.com" }, T0);
    await account();
    for (const [i, email] of ["ravi@example.com", "nobody@example.com"].entries()) {
      const who = { ...ME, waUserId: `CA.y${i}` };
      const code = await mailedCode(who);
      await requestCode(h.db, { ...who, email }, T0);
      expect(await submitCode(h.db, who, code, T0)).toBe("wrong");
    }
  });
});

describe("entering the code", () => {
  it("right code links once", async () => {
    const id = await account();
    const code = await mailedCode();
    expect(await submitCode(h.db, ME, ` ${code.slice(0, 3)} ${code.slice(3)} `, T0)).toBe("linked");
    expect(await findLink(h.db, WA)).toEqual({ userId: id, name: "Asha", orderId: null });
    expect((await links())[0]!.phone).toBe(PHONE);
    expect(await submitCode(h.db, ME, code, T0)).toBe("expired");
    expect(await pendingStep(h.db, WA, T0)).toBeNull();
  });

  it("five wrong tries end the code", async () => {
    await account();
    const code = await mailedCode();
    for (let i = 0; i < 5; i++) expect(await submitCode(h.db, ME, wrongFor(code), T0)).toBe("wrong");
    expect(await submitCode(h.db, ME, code, T0)).toBe("expired");
    expect(await pendingStep(h.db, WA, T0)).toBeNull();
    const next = await mailedCode();
    expect(await submitCode(h.db, ME, next, T0 + 601_000)).toBe("expired");
    expect(await findLink(h.db, WA)).toBeNull();
  });

  it("the fifth try may still be the right one", async () => {
    await account();
    const code = await mailedCode();
    for (let i = 0; i < 4; i++) await submitCode(h.db, ME, wrongFor(code), T0);
    expect(await submitCode(h.db, ME, code, T0)).toBe("linked");
  });

  it("a code only works from the WhatsApp it was asked from", async () => {
    await account();
    const code = await mailedCode();
    await mailedCode({ waUserId: "CA.thief", phone: PHONE });
    const mine = (await h.db.select().from(s.whatsappCodes).where(eq(s.whatsappCodes.waUserId, WA)))[0]!;
    // Even with the stored hash copied across.
    await h.db.update(s.whatsappCodes).set({ codeHash: mine.codeHash }).where(eq(s.whatsappCodes.waUserId, "CA.thief"));
    expect(await submitCode(h.db, { waUserId: "CA.thief", phone: PHONE }, code, T0)).toBe("wrong");
    expect(await submitCode(h.db, { waUserId: "CA.none", phone: PHONE }, code, T0)).toBe("expired");
  });

  it("two right answers at once link once", async () => {
    await account();
    const code = await mailedCode();
    const results = await Promise.all([1, 2, 3].map(() => submitCode(h.db, ME, code, T0)));
    expect(results.sort()).toEqual(["expired", "expired", "linked"]);
    expect(await links()).toHaveLength(1);
  });

  it("many guesses at once still get five tries", async () => {
    await account();
    const code = await mailedCode();
    const results = await Promise.all(Array.from({ length: 12 }, () => submitCode(h.db, ME, wrongFor(code), T0)));
    expect(results.filter((r) => r === "wrong")).toHaveLength(5);
  });

  it("a failed link write keeps the code and tells nothing private", async () => {
    await account();
    const code = await mailedCode();
    for (let i = 0; i < 4; i++) await submitCode(h.db, ME, wrongFor(code), T0);
    await h.d1.exec("CREATE TRIGGER no_link BEFORE INSERT ON whatsapp_links BEGIN SELECT RAISE(ABORT, 'down'); END");
    const error = await submitCode(h.db, ME, code, T0).then(() => null, (e: Error) => e);
    await h.d1.exec("DROP TRIGGER no_link");
    expect(error).toBeInstanceOf(Error);
    const said = `${error!.message} ${String(error!.cause ?? "")} ${error!.stack}`;
    for (const secret of [code, EMAIL, PHONE]) expect(said).not.toContain(secret);
    expect(await submitCode(h.db, ME, code, T0)).toBe("linked");
  });

  it("an account disabled after the mail went out does not link", async () => {
    const id = await account();
    const code = await mailedCode();
    await h.db.update(s.users).set({ status: "suspended" }).where(eq(s.users.id, id));
    expect(await submitCode(h.db, ME, code, T0)).toBe("wrong");
    expect(await links()).toEqual([]);
  });
});

describe("the link", () => {
  it("linking again replaces the old link", async () => {
    const asha = await account();
    const connect = async (who: Parameters<typeof requestCode>[1]) => expect(await submitCode(h.db, who, await mailedCode(who), T0)).toBe("linked");
    await connect(ME);
    // A new WhatsApp on the same account.
    await connect({ waUserId: "CA.new", phone: null, email: EMAIL });
    expect(await findLink(h.db, WA)).toBeNull();
    expect((await findLink(h.db, "CA.new"))?.userId).toBe(asha);
    // A new account on the same WhatsApp, while that account is linked elsewhere.
    const ravi = await account({ email: "ravi@example.com", phone: null, name: "Ravi" });
    await connect({ ...ME, email: "ravi@example.com" });
    await connect({ waUserId: "CA.new", phone: null, email: "ravi@example.com" });
    expect(await links()).toHaveLength(1);
    expect(await findLink(h.db, "CA.new")).toEqual({ userId: ravi, name: "Ravi", orderId: null });
  });

  it("a disabled account is not linked", async () => {
    const id = await account();
    await submitCode(h.db, ME, await mailedCode(), T0);
    for (const change of [{ status: "inactive" }, { status: "deleted" }, { status: "active", role: "member" }] as const) {
      await h.db.update(s.users).set(change).where(eq(s.users.id, id));
      expect(await findLink(h.db, WA)).toBeNull();
    }
    await h.db.update(s.users).set({ role: "user" }).where(eq(s.users.id, id));
    expect((await findLink(h.db, WA))?.userId).toBe(id);
  });

  it("disconnecting removes the link, the chosen plan and a waiting code", async () => {
    const id = await account();
    for (const by of [{ waUserId: WA }, { userId: id }]) {
      await submitCode(h.db, ME, await mailedCode(ME, Date.now()), Date.now());
      await h.db.update(s.whatsappLinks).set({ orderId: "ord_1" });
      await askForEmail(h.db, WA, T0);
      await askForEmail(h.db, "CA.other", T0);
      await unlink(h.db, by);
      expect(await links()).toEqual([]);
      expect((await h.db.select().from(s.whatsappCodes)).map((c) => c.waUserId)).toEqual(["CA.other"]);
      await h.db.delete(s.otpThrottle);
    }
  });

  describe("ends every code still waiting for the account, whoever asked for it", () => {
    const OTHER = { waUserId: "CA.2", phone: PHONE };
    const connect = async () => expect(await submitCode(h.db, ME, await mailedCode(), T0)).toBe("linked");

    it.each(["userId", "waUserId"] as const)("when disconnecting by %s", async (by) => {
      const id = await account();
      await connect();
      const code = await mailedCode(OTHER);
      await account({ email: "ravi@example.com", phone: null });
      const ravis = { waUserId: "CA.ravi", phone: null, email: "ravi@example.com" };
      const unrelated = await mailedCode(ravis);
      await unlink(h.db, by === "userId" ? { userId: id } : { waUserId: WA });
      expect(await submitCode(h.db, OTHER, code, T0)).toBe("expired");
      expect(await links()).toEqual([]);
      expect(await submitCode(h.db, ravis, unrelated, T0)).toBe("linked");
    });

    it("when the account was never connected", async () => {
      const id = await account();
      const code = await mailedCode(OTHER);
      await unlink(h.db, { userId: id });
      expect(await submitCode(h.db, OTHER, code, T0)).toBe("expired");
    });

    it("when another WhatsApp connects first", async () => {
      await account();
      const code = await mailedCode(OTHER);
      await connect();
      expect(await submitCode(h.db, OTHER, code, T0)).toBe("expired");
      expect((await links()).map((l) => l.waUserId)).toEqual([WA]);
    });

    it("so two WhatsApp users answering at once leave one link", async () => {
      await account();
      const [a, b] = [await mailedCode(), await mailedCode(OTHER)];
      expect((await Promise.all([submitCode(h.db, ME, a, T0), submitCode(h.db, OTHER, b, T0)])).sort()).toEqual(["expired", "linked"]);
      expect(await links()).toHaveLength(1);
    });
  });
});
