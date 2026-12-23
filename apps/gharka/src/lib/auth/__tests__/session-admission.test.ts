import { parseLastUser } from "@foundry/auth/last-user";
import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, test } from "vitest";
import { applyMigrations } from "../../../../test/migrate";
import { addMember, BASE, freshId, freshIp, headersFor, insertOrg, insertUser, json, signIn, signInResponse } from "../../../../test/helpers";
import { createAuth } from "../index";
import { getSession } from "../session";

beforeAll(applyMigrations);

const remove = async (id: string) => {
  await env.DB.batch([
    env.DB.prepare("update users set status = 'removed' where id = ?").bind(id),
    env.DB.prepare("delete from sessions where user_id = ?").bind(id),
    env.DB.prepare("delete from accounts where user_id = ? and provider_id = 'credential'").bind(id),
  ]);
};

describe("active organisation on sign-in", () => {
  const activeOrg = async (userId: string) =>
    (await env.DB.prepare("select active_organization_id as org from sessions where user_id = ? order by created_at desc").bind(userId).first<{ org: string | null }>())?.org;

  test("a member signs in to their most recent organisation", async () => {
    const email = `o-${freshId()}@gharka.test`;
    const id = await insertUser(email, "member");
    await env.DB.prepare("delete from members where user_id = ?").bind(id).run();
    const older = await insertOrg();
    const newer = await insertOrg();
    await addMember(id, older, "member", 1);
    await addMember(id, newer, "admin", 2);
    await signIn(email);
    expect(await activeOrg(id)).toBe(newer);
  });

  test("a user with no membership signs in with no active organisation", async () => {
    const email = `n-${freshId()}@gharka.test`;
    const id = await insertUser(email, "member");
    await env.DB.prepare("delete from members where user_id = ?").bind(id).run();
    await signIn(email);
    expect(await activeOrg(id)).toBeNull();
  });
});

describe("session admission", () => {
  test("an active user can sign in and holds a session", async () => {
    const email = `a-${freshId()}@gharka.test`;
    await insertUser(email, "member");
    const headers = headersFor(await signIn(email));
    expect((await getSession(env, headers))?.email).toBe(email);
  });

  test("signing in remembers who it was, without a token", async () => {
    const email = `w-${freshId()}@gharka.test`;
    await insertUser(email, "member");
    const cookie = (await signInResponse(email)).headers.getSetCookie().find((c) => c.startsWith("last_user="));
    // Decoded once, as the server's cookie reader hands it over.
    const value = decodeURIComponent(cookie?.split(";")[0]?.slice("last_user=".length) ?? "");
    expect(parseLastUser(value)).toMatchObject({ email, method: "email" });
    expect(cookie).not.toContain("HttpOnly");
  });

  test("a removed user is rejected at sign-in", async () => {
    const email = `r-${freshId()}@gharka.test`;
    await insertUser(email, "member", "removed");
    const res = await SELF.fetch(`${BASE}/sign-in/email-otp`, {
      method: "POST",
      headers: { ...json, ...freshIp() },
      body: JSON.stringify({ email, otp: "123456" }),
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  test("an existing session is rejected on its next request after removal", async () => {
    const email = `e-${freshId()}@gharka.test`;
    const id = await insertUser(email, "member");
    const headers = headersFor(await signIn(email));
    expect(await getSession(env, headers)).not.toBeNull();
    await env.DB.prepare("update users set status = 'removed' where id = ?").bind(id).run();
    expect(await getSession(env, headers)).toBeNull();
  });

  test("after removal and re-invite the old password fails", async () => {
    const email = `p-${freshId()}@gharka.test`;
    const id = await insertUser(email, "member");
    const ctx = await (await createAuth(env)).$context;
    const now = Date.now();
    await env.DB.prepare(
      "insert into accounts (id, user_id, account_id, provider_id, password, created_at, updated_at) values (?, ?, ?, 'credential', ?, ?, ?)",
    )
      .bind(`acc_${freshId()}`, id, id, await ctx.password.hash("old-password-1"), now, now)
      .run();
    const login = () =>
      SELF.fetch(`${BASE}/sign-in/email`, {
        method: "POST",
        headers: { ...json, ...freshIp() },
        body: JSON.stringify({ email, password: "old-password-1" }),
      });
    expect((await login()).status).toBe(200);

    await remove(id);
    await env.DB.prepare("update users set status = 'active', password_set = 0 where id = ?").bind(id).run();
    expect((await login()).status).toBeGreaterThanOrEqual(400);
  });
});
