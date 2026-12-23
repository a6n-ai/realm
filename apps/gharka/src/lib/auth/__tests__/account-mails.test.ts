import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, test } from "vitest";
import { BASE, freshId, freshIp, insertCustomer, insertUser, json, signIn } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { memoryMailer } from "../../mail/memory-mailer";

beforeAll(applyMigrations);

const post = (path: string, body: unknown) => SELF.fetch(`${BASE}${path}`, { method: "POST", headers: { ...json, ...freshIp() }, body: JSON.stringify(body) });
const events = (email: string, event: string) => memoryMailer.sent.filter((m) => m.kind === "event" && m.to === email && m.event === event);
const settle = () => new Promise((r) => setTimeout(r, 150));
// The shared helper reads the newest code at once; a second sign-in must wait for the new one.
async function signInAgain(email: string) {
  const before = memoryMailer.lastCode(email);
  expect((await post("/email-otp/send-verification-otp", { email, type: "sign-in" })).status).toBe(200);
  await expect.poll(() => memoryMailer.lastCode(email)).not.toBe(before);
  expect((await post("/sign-in/email-otp", { email, otp: memoryMailer.lastCode(email) })).status).toBe(200);
}
async function reset(email: string) {
  const before = memoryMailer.lastCode(email);
  expect((await post("/email-otp/request-password-reset", { email })).status).toBe(200);
  await expect.poll(() => memoryMailer.lastCode(email)).not.toBe(before);
  return post("/email-otp/reset-password", { email, otp: memoryMailer.lastCode(email), password: "a-new-password-12" });
}

describe("password changed mail", () => {
  test("a reset on an account that already had a password sends it", async () => {
    const email = `pc-${freshId()}@gharka.test`;
    await insertUser(email, "member");
    expect((await reset(email)).status).toBe(200);
    await expect.poll(() => events(email, "password_changed").length).toBe(1);
  });

  test("the first password set sends nothing", async () => {
    const email = `first-${freshId()}@gharka.test`;
    const id = await insertUser(email, "member");
    await env.DB.prepare("update users set password_set = 0 where id = ?").bind(id).run();
    expect((await reset(email)).status).toBe(200);
    await settle();
    expect(events(email, "password_changed")).toHaveLength(0);
  });
});

describe("welcome mail", () => {
  test("a customer's first sign-in sends it once", async () => {
    const email = `welcome-${freshId()}@gharka.test`;
    await insertCustomer(email);
    await signIn(email);
    await expect.poll(() => events(email, "welcome").length).toBe(1);
    await signInAgain(email);
    await settle();
    expect(events(email, "welcome")).toHaveLength(1);
  });

  test("staff never get it", async () => {
    const email = `staff-${freshId()}@gharka.test`;
    await insertUser(email, "member");
    await signIn(email);
    await settle();
    expect(events(email, "welcome")).toHaveLength(0);
  });

  test("a mail failure does not fail the sign-in", async () => {
    const email = `fail-${freshId()}@gharka.test`;
    await insertCustomer(email);
    memoryMailer.failEvents(true);
    try {
      await signIn(email);
    } finally {
      memoryMailer.failEvents(false);
    }
  });
});
