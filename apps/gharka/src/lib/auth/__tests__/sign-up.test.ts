import { env } from "cloudflare:test";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { insertUser, userIdByEmail, userRow } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { memoryMailer } from "../../mail/memory-mailer";
import { signUpCustomer, signUpFromRequest } from "../sign-up";
import { verifyTurnstile } from "../turnstile";

beforeAll(applyMigrations);
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const yes = async () => true;
const input = (email: string, name = "New Person") => ({ email, name, turnstileToken: "token" });
const limited = { ok: false, code: "rate_limited" };

describe("signUpCustomer", () => {
  test("keeps the plan page's picks for staff to follow up, even if the code is never entered", async () => {
    await env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values ('org_site', 'Gharka', 'gharka', 1)").run();
    await env.DB.prepare(`insert or replace into duration_packages (id, created_at, updated_at, organization_id, label, days, unit, day_sets, max_count)
      values ('dur_site', 0, 0, 'org_site', 'By the day', 1, 'days', '[["mon","tue","wed","thu","fri","sat"]]', 312)`).run();
    const draft = { plan: "balanced", portion: "medium" as const, meals: "lunch", period: "dur_site", set: "mon,tue,wed,thu,fri,sat", count: 6 };
    expect(await signUpCustomer(env, { ...input("Lead@Example.com", "Lee"), draft }, "1.1.1.9", yes)).toEqual({ ok: true });
    const row = await env.DB.prepare("select organization_id, customer_id, email, name, plan, days from checkout_drafts where email = 'lead@example.com'").first();
    expect(row).toEqual({ organization_id: "org_site", customer_id: null, email: "lead@example.com", name: "Lee", plan: "balanced", days: 6 });
  });

  test("creates a customer with no password and mails a code", async () => {
    expect(await signUpCustomer(env, input(" New@Example.com ", "  New Person "), "1.1.1.1", yes)).toEqual({ ok: true });
    await expect.poll(() => memoryMailer.lastCode("new@example.com")).toMatch(/^\d{6}$/);
    const id = (await userIdByEmail("new@example.com"))!;
    expect(await userRow(id)).toMatchObject({ name: "New Person", status: "active", password_set: 0, email_verified: 0 });
    const rows = await env.DB.prepare("select (select count(*) from accounts where user_id = ?1) + (select count(*) from members where user_id = ?1) as n").bind(id).first<{ n: number }>();
    expect(rows?.n).toBe(0);
  });

  test("an existing staff account gets the same answer and is not touched", async () => {
    const id = await insertUser("boss@example.com", "owner");
    const before = await userRow(id);
    expect(await signUpCustomer(env, input("Boss@Example.com", "Evil"), "1.1.1.2", yes)).toEqual({ ok: true });
    expect(await userRow(id)).toEqual(before);
    expect(before).toMatchObject({ name: "boss@example.com" });
  });

  test("a removed account gets the same answer, no code, and stays removed", async () => {
    const gone = await insertUser("gone@example.com", "member", "removed");
    expect(await signUpCustomer(env, input("gone@example.com"), "1.1.1.3", yes)).toEqual({ ok: true });
    expect(await userRow(gone)).toMatchObject({ status: "removed" });
    // A later send finishing proves the background queue had its turn.
    await signUpCustomer(env, input("after-gone@example.com"), "1.1.1.30", yes);
    await expect.poll(() => memoryMailer.lastCode("after-gone@example.com")).toBeDefined();
    expect(memoryMailer.lastCode("gone@example.com")).toBeUndefined();
  });

  test("a failed bot check writes nothing", async () => {
    expect(await signUpCustomer(env, input("bot@example.com"), "1.1.1.4", async () => false)).toEqual({ ok: false, code: "captcha" });
    expect(await userIdByEmail("bot@example.com")).toBeUndefined();
    expect(await env.DB.prepare("select 1 from rate_limits where key = 'signup:email:bot@example.com'").first()).toBeNull();
  });

  test("a sign-in without a name makes an account named by its email", async () => {
    expect(await signUpCustomer(env, input("no-name@example.com", "  "), "1.1.1.9", yes)).toEqual({ ok: true });
    const row = await env.DB.prepare("select name from users where email = ?").bind("no-name@example.com").first();
    expect(row).toEqual({ name: "no-name@example.com" });
  });

  test("bad input is refused before the bot check", async () => {
    const verify = vi.fn(yes);
    for (const bad of [input("not-an-email"), input("a@example.com", "x".repeat(81)), {} as never]) {
      expect(await signUpCustomer(env, bad, "1.1.1.5", verify)).toEqual({ ok: false, code: "invalid" });
    }
    expect(verify).not.toHaveBeenCalled();
  });

  test("without a configured Turnstile the default check refuses and never calls out", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    for (const keys of [{}, { TURNSTILE_SITE_KEY: "site" }, { TURNSTILE_SECRET_KEY: "secret" }, { TURNSTILE_SITE_KEY: "", TURNSTILE_SECRET_KEY: "" }]) {
      const bare = { ...env, TURNSTILE_SITE_KEY: undefined, TURNSTILE_SECRET_KEY: undefined, ...keys };
      expect(await signUpCustomer(bare, input("nokeys@example.com"), "1.1.1.6")).toEqual({ ok: false, code: "captcha" });
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(await userIdByEmail("nokeys@example.com")).toBeUndefined();
  });

  test("5 per IP per hour", async () => {
    for (let i = 0; i < 5; i++) expect(await signUpCustomer(env, input(`p${i}@example.com`), "2.2.2.2", yes)).toEqual({ ok: true });
    expect(await signUpCustomer(env, input("p6@example.com"), "2.2.2.2", yes)).toEqual(limited);
    expect(await userIdByEmail("p6@example.com")).toBeUndefined();
    // A refused IP must not use up the address's own allowance.
    expect(await env.DB.prepare("select 1 from rate_limits where key = 'signup:email:p6@example.com'").first()).toBeNull();
  });

  test("3 per email per hour, then the window reopens", async () => {
    for (let i = 0; i < 3; i++) expect(await signUpCustomer(env, input("same@example.com"), `3.3.3.${i}`, yes)).toEqual({ ok: true });
    expect(await signUpCustomer(env, input("same@example.com"), "3.3.3.9", yes)).toEqual(limited);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 61 * 60_000);
    expect(await signUpCustomer(env, input("same@example.com"), "3.3.3.10", yes)).toEqual({ ok: true });
  });

  test("Better Auth pruning the shared table does not shorten the hour", async () => {
    for (let i = 0; i < 3; i++) await signUpCustomer(env, input("pruned@example.com"), `4.4.4.${i}`, yes);
    // What its limiter runs: delete every row older than its longest window (10 minutes). Here, 11 minutes from now.
    await env.DB.prepare("delete from rate_limits where last_request < ?").bind(Date.now() + 11 * 60_000 - 600_000).run();
    expect(await signUpCustomer(env, input("pruned@example.com"), "4.4.4.9", yes)).toEqual(limited);
  });

  test("a request from another origin is refused and writes nothing", async () => {
    const headers = new Headers({ origin: "https://evil.example", "cf-connecting-ip": "5.5.5.5" });
    await expect(signUpFromRequest(env, headers, input("cross@example.com"), yes)).rejects.toMatchObject({ status: 403, message: "bad_origin" });
    expect(await userIdByEmail("cross@example.com")).toBeUndefined();
  });

  test("the IP limit counts the edge header, and a request without one still has a limit", async () => {
    const ips: string[] = [];
    const spy = async (_token: string, ip: string) => {
      ips.push(ip);
      return true;
    };
    await signUpFromRequest(env, new Headers({ "cf-connecting-ip": "6.6.6.6", "x-forwarded-for": "9.9.9.9" }), input("edge@example.com"), spy);
    await signUpFromRequest(env, new Headers({ origin: "http://app.localhost" }), input("noedge@example.com"), spy);
    expect(ips).toEqual(["6.6.6.6", "unknown"]);
    expect(await env.DB.prepare("select count from rate_limits where key = 'signup:ip:unknown'").first()).toMatchObject({ count: 1 });
  });
});

describe("verifyTurnstile", () => {
  const configured = { TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret" };
  const answer = (body: string, status = 200) => vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(body, { status }));

  test("passes only on success: true", async () => {
    const fetch = answer('{"success":true}');
    expect(await verifyTurnstile(configured, "token", "7.7.7.7")).toBe(true);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(Object.fromEntries(init!.body as FormData)).toEqual({ secret: "secret", response: "token", remoteip: "7.7.7.7" });
  });

  test("fails closed", async () => {
    for (const [body, status] of [['{"success":false}', 200], ['{"success":"true"}', 200], ['{"success":true}', 500], ["<html>", 200], ["null", 200]] as const) {
      answer(body, status);
      expect(await verifyTurnstile(configured, "token", "7.7.7.7"), body).toBe(false);
    }
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("offline"));
    expect(await verifyTurnstile(configured, "token", "7.7.7.7")).toBe(false);
    // A Secrets Store binding whose secret is missing throws.
    const broken = { get: async () => Promise.reject(new Error("no such secret")) } as unknown as SecretsStoreSecret;
    expect(await verifyTurnstile({ ...configured, TURNSTILE_SECRET_KEY: broken }, "token", "7.7.7.7")).toBe(false);
    expect(await verifyTurnstile(configured, "", "7.7.7.7")).toBe(false);
  });
});
