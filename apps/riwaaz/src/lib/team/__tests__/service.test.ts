import { env, SELF } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import {
  actorOf, BASE, freshIp, headersFor, insertCustomer, insertOrg, json, memberRows, memberStmt, orgStmt, sessionRows, signIn, TEST_ORG,
  userIdByEmail, userRow,
} from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { createAuth } from "../../auth";
import { requireActor } from "../../auth/actor";
import { createMemoryMailer } from "../../mail/memory-mailer";
import { MailUnavailableError } from "../../mail/mailer";
import { createTeamService } from "../service";

const NOW = Date.now();
const admin = actorOf("usr_admin", "Ada", "owner");
const admin2 = actorOf("usr_admin2", "Bo", "owner");
const AUTH_URL = "http://localhost";
const all = <T>(q: string, ...args: unknown[]) => env.DB.prepare(q).bind(...args).all<T>().then((r) => r.results);
const mk = (mailer = createMemoryMailer()) => ({ mailer, svc: createTeamService(getDb(env), TEST_ORG, mailer, AUTH_URL) });

const user = (id: string, email = `${id}@x.io`) =>
  env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values (?, ?, ?, 'active', ?, ?)").bind(id, id, email, NOW, NOW);
const session = (id: string, userId: string) =>
  env.DB.prepare("insert into sessions (id, user_id, token, expires_at, created_at, updated_at) values (?, ?, ?, ?, ?, ?)").bind(id, userId, id, NOW + 1e6, NOW, NOW);
const credential = (userId: string, hash: string) =>
  env.DB.prepare("insert into accounts (id, user_id, account_id, provider_id, password, created_at, updated_at) values (?, ?, ?, 'credential', ?, ?, ?)").bind(`acc_${userId}`, userId, userId, hash, NOW, NOW);

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("delete from audit_log"),
    env.DB.prepare("delete from invites"),
    env.DB.prepare("delete from sessions"),
    env.DB.prepare("delete from accounts"),
    env.DB.prepare("delete from verifications"),
    env.DB.prepare("delete from rate_limits"),
    env.DB.prepare("delete from users"),
    user("usr_admin"),
    user("usr_admin2"),
    user("usr_sam"),
    orgStmt(),
    memberStmt("usr_admin", "owner"),
    memberStmt("usr_admin2", "owner"),
    memberStmt("usr_sam"),
  ]);
});

describe("remove", () => {
  test("removal keeps the account usable as a customer", async () => {
    await env.DB.batch([
      env.DB.prepare("update users set password_set = 1 where id = 'usr_sam'"),
      session("ses_sam", "usr_sam"),
      credential("usr_sam", "h"),
    ]);
    expect(await mk().svc.remove("usr_sam", admin)).toEqual({ removed: true });
    expect(await userRow("usr_sam")).toMatchObject({ status: "active", password_set: 0 });
    expect(await memberRows("usr_sam")).toHaveLength(0);
    expect(await sessionRows("usr_sam")).toHaveLength(0);
    expect(await all("select * from accounts")).toHaveLength(0);
    expect(await all("select * from audit_log where action = 'team.remove' and target = 'usr_sam'")).toHaveLength(1);
    // They can still sign in by email code, but no longer as staff.
    const cookie = await signIn("usr_sam@x.io");
    await expect(requireActor(env, headersFor(cookie))).rejects.toMatchObject({ message: "no_organization" });
  });

  test("refuses self and the last owner with the right reasons", async () => {
    const { svc } = mk();
    expect(await svc.remove("usr_admin", admin)).toEqual({ removed: false, reason: "self" });
    await env.DB.prepare("delete from members where user_id = 'usr_admin2'").run();
    expect(await svc.remove("usr_admin", admin2)).toEqual({ removed: false, reason: "last_owner" });
    expect(await svc.remove("usr_admin2", admin)).toEqual({ removed: false, reason: "already_removed" });
    expect(await all("select * from audit_log")).toHaveLength(0);
  });

  test("two owners removing each other at once leave one owner", async () => {
    const { svc } = mk();
    const r = await Promise.all([svc.remove("usr_admin2", admin), svc.remove("usr_admin", admin2)]);
    expect(r.filter((x) => x.removed)).toHaveLength(1);
    expect(r.find((x) => !x.removed)).toMatchObject({ reason: "last_owner" });
    expect(await all("select * from members where organization_id = 'org_test' and role = 'owner'")).toHaveLength(1);
  });

  test("a repeat removal writes no second audit row", async () => {
    const { svc } = mk();
    await svc.remove("usr_sam", admin);
    expect(await svc.remove("usr_sam", admin)).toEqual({ removed: false, reason: "already_removed" });
    expect(await all("select * from audit_log")).toHaveLength(1);
  });

  test("deletes sessions, credential accounts and verifications keyed by the email", async () => {
    await env.DB.batch([
      env.DB.prepare("insert into sessions (id, user_id, token, expires_at, created_at, updated_at) values ('ses_1', 'usr_sam', 't', ?, ?, ?)").bind(NOW + 1e6, NOW, NOW),
      env.DB.prepare("insert into accounts (id, user_id, account_id, provider_id, password, created_at, updated_at) values ('acc_1', 'usr_sam', 'usr_sam', 'credential', 'h', ?, ?)").bind(NOW, NOW),
      env.DB.prepare("insert into accounts (id, user_id, account_id, provider_id, created_at, updated_at) values ('acc_2', 'usr_sam', 'g', 'google', ?, ?)").bind(NOW, NOW),
      env.DB.prepare("insert into verifications (id, identifier, value, expires_at, created_at, updated_at) values ('ver_1', 'sign-in-otp-usr_sam@x.io', 'v', ?, ?, ?)").bind(NOW + 1e6, NOW, NOW),
      env.DB.prepare("insert into verifications (id, identifier, value, expires_at, created_at, updated_at) values ('ver_2', 'sign-in-otp-other@x.io', 'v', ?, ?, ?)").bind(NOW + 1e6, NOW, NOW),
    ]);
    await mk().svc.remove("usr_sam", admin);
    expect(await all("select * from sessions")).toHaveLength(0);
    expect(await all("select id from accounts")).toEqual([{ id: "acc_2" }]);
    expect(await all("select id from verifications")).toEqual([{ id: "ver_2" }]);
  });
});

describe("remove isolation", () => {
  test("deletes only the removed user's codes, not a longer email's", async () => {
    const ver = (id: string, ident: string) =>
      env.DB.prepare("insert into verifications (id, identifier, value, expires_at, created_at, updated_at) values (?, ?, 'v', ?, ?, ?)").bind(id, ident, NOW + 1e6, NOW, NOW);
    await env.DB.batch([
      user("usr_b", "b@x.com"),
      memberStmt("usr_b"),
      ver("v1", "sign-in-otp-b@x.com"),
      ver("v2", "forget-password-otp-b@x.com"),
      ver("v3", "sign-in-otp-a.b@x.com"),
      ver("v4", "email-verification-otp-a.b@x.com"),
    ]);
    expect(await mk().svc.remove("usr_b", admin)).toEqual({ removed: true });
    expect((await all<{ id: string }>("select id from verifications order by id")).map((r) => r.id)).toEqual(["v3", "v4"]);
  });
});

describe("invite", () => {
  test("two concurrent invites of one new email: one ok, one already_active, one row, one mail", async () => {
    const mailer = createMemoryMailer();
    const a = createTeamService(getDb(env), TEST_ORG, mailer, AUTH_URL);
    const b = createTeamService(getDb(env), TEST_ORG, mailer, AUTH_URL);
    const r = await Promise.all([a.invite({ email: "race@x.io", name: "R", role: "member" }, admin), b.invite({ email: "race@x.io", name: "R", role: "member" }, admin)]);
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(r.filter((x) => !x.ok)).toEqual([{ ok: false, code: "already_active" }]);
    expect(await all("select * from invites")).toHaveLength(1);
    expect(mailer.sent).toHaveLength(1);
  });

  test("a trailing slash on appUrl does not double up in the link", async () => {
    const svc = createTeamService(getDb(env), TEST_ORG, createMemoryMailer(), "http://localhost/");
    expect(await svc.invite({ email: "s@x.io", name: "S", role: "member" }, admin)).toMatchObject({ inviteLink: "http://localhost/login?email=s%40x.io&invited=1" });
  });

  test("creates the user and an invites row, sends the link and records the message id", async () => {
    const { svc, mailer } = mk();
    const r = await svc.invite({ email: "New@X.io", name: "New", role: "member" }, admin);
    expect(r).toEqual({ ok: true, sent: true, inviteLink: "http://localhost/login?email=new%40x.io&invited=1" });
    const [u] = await all<{ id: string; password_set: number }>("select * from users where email = 'new@x.io'");
    expect(u).toMatchObject({ password_set: 0 });
    expect(await all("select role from members where user_id = ? and organization_id = 'org_test'", u!.id)).toEqual([{ role: "member" }]);
    const [inv] = await all<{ n: number; idempotency_key: string; relay_message_id: string | null; sent_at: number | null }>("select * from invites");
    expect(inv).toMatchObject({ n: 1, idempotency_key: `invite:${u!.id}:org_test:1` });
    expect(inv!.relay_message_id).toMatch(/^mem_/);
    expect(inv!.sent_at).not.toBeNull();
    expect(mailer.sent).toMatchObject([{ kind: "invite", to: "new@x.io", inviterName: "Ada" }]);
    expect(await all("select * from audit_log")).toHaveLength(0);
  });

  test("a Relay failure still creates the user, keeps a null message id and returns the link", async () => {
    const { svc, mailer } = mk();
    mailer.failInvites(true);
    const r = await svc.invite({ email: "f@x.io", name: "F", role: "member" }, admin);
    expect(r).toMatchObject({ ok: true, sent: false, inviteLink: expect.stringContaining("/login?email=f%40x.io") });
    expect(await all("select * from users where email = 'f@x.io'")).toHaveLength(1);
    expect(await all("select relay_message_id from invites")).toEqual([{ relay_message_id: null }]);
  });

  test("a Relay refusal code reaches the caller as reason; other failure text does not", async () => {
    const { svc, mailer } = mk();
    mailer.failInvites(true);
    expect(await svc.invite({ email: "g@x.io", name: "G", role: "member" }, admin)).not.toHaveProperty("reason");
    mailer.failInvites(true, "no default sender");
    expect(await svc.invite({ email: "h@x.io", name: "H", role: "member" }, admin)).toMatchObject({ ok: true, sent: false, reason: "no_default_sender" });
    mailer.failInvites(true, "sender_not_verified");
    expect(await svc.invite({ email: "i@x.io", name: "I", role: "member" }, admin)).toMatchObject({ sent: false, reason: "sender_not_verified" });
  });

  test("a missing mail binding returns mail_unavailable and creates no user", async () => {
    const svc = createTeamService(getDb(env), TEST_ORG, () => { throw new MailUnavailableError("RELAY binding missing"); }, AUTH_URL);
    expect(await svc.invite({ email: "m@x.io", name: "M", role: "member" }, admin)).toEqual({ ok: false, code: "mail_unavailable" });
    expect(await all("select * from users where email = 'm@x.io'")).toHaveLength(0);
    expect(await all("select * from invites")).toHaveLength(0);
  });

  test("an active email returns already_active and writes no row", async () => {
    const r = await mk().svc.invite({ email: "usr_sam@x.io", name: "Sam", role: "member" }, admin);
    expect(r).toEqual({ ok: false, code: "already_active" });
    expect(await all("select * from invites")).toHaveLength(0);
  });

  test("two concurrent resends get distinct n values", async () => {
    const { svc } = mk();
    await svc.invite({ email: "c@x.io", name: "C", role: "member" }, admin);
    const [{ id }] = await all<{ id: string }>("select id from users where email = 'c@x.io'") as [{ id: string }];
    await Promise.all([svc.resendInvite(id, admin), svc.resendInvite(id, admin)]);
    expect((await all<{ n: number }>("select n from invites order by n")).map((r) => r.n)).toEqual([1, 2, 3]);
  });

  test("inviteStatuses reads the latest row per user, failed when no message id", async () => {
    const { svc, mailer } = mk();
    await svc.invite({ email: "s@x.io", name: "S", role: "member" }, admin);
    mailer.failInvites(true);
    await svc.invite({ email: "t@x.io", name: "T", role: "member" }, admin);
    const ids = (await all<{ id: string; email: string }>("select id, email from users where email in ('s@x.io','t@x.io') order by email")).map((r) => r.id);
    expect(await svc.inviteStatuses(ids)).toEqual({ [ids[0]!]: "sent", [ids[1]!]: "failed" });
  });

  test("a Relay status failure maps every looked-up member to unknown instead of throwing", async () => {
    const { svc, mailer } = mk();
    await svc.invite({ email: "s@x.io", name: "S", role: "member" }, admin);
    mailer.failInvites(true);
    await svc.invite({ email: "t@x.io", name: "T", role: "member" }, admin);
    const ids = (await all<{ id: string }>("select id from users where email in ('s@x.io','t@x.io') order by email")).map((r) => r.id);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const down = createTeamService(getDb(env), TEST_ORG, { ...mailer, statusByKeys: async () => { throw new Error("relay down"); } }, AUTH_URL);
    expect(await down.inviteStatuses(ids)).toEqual({ [ids[0]!]: "unknown", [ids[1]!]: "failed" });
    log.mockRestore();
  });

  test("list returns the latest invite", async () => {
    const { svc } = mk();
    await svc.invite({ email: "l@x.io", name: "L", role: "member" }, admin);
    const rows = await svc.list();
    expect(rows.find((r) => r.id === "usr_sam")).toMatchObject({ latestInvite: null });
    expect(rows.find((r) => r.email === "l@x.io")).toMatchObject({ latestInvite: { n: 1 }, passwordSet: false });
  });

  test("an invite of an existing customer reuses the account", async () => {
    const customerId = await insertCustomer("c@example.com");
    expect(await mk().svc.invite({ email: "c@example.com", name: "C", role: "member" }, admin)).toMatchObject({ ok: true, sent: true });
    expect(await userIdByEmail("c@example.com")).toBe(customerId);
    expect(await memberRows(customerId)).toHaveLength(1);
  });

  // A stranger can sign up with this email under any name: staff lists and mails must show the inviter's.
  test("a first invite replaces the name chosen at sign-up", async () => {
    const id = await insertCustomer("squat@example.com");
    await env.DB.prepare("update users set name = 'Stranger' where id = ?").bind(id).run();
    expect(await mk().svc.invite({ email: "squat@example.com", name: "Priya Shah", role: "member" }, admin)).toMatchObject({ ok: true });
    expect(await userRow(id)).toMatchObject({ name: "Priya Shah" });
  });

  // Someone may have signed up with another person's email: nothing they hold may carry into staff access.
  test("a customer who becomes staff loses the old session and password", async () => {
    const id = await insertCustomer("c3@example.com");
    await env.DB.batch([
      env.DB.prepare("update users set password_set = 1, email_verified = 1 where id = ?").bind(id),
      credential(id, "h"),
    ]);
    const old = headersFor(await signIn("c3@example.com"));
    expect(await mk().svc.invite({ email: "c3@example.com", name: "C", role: "member" }, admin)).toMatchObject({ ok: true });
    await expect(requireActor(env, old)).rejects.toMatchObject({ message: "unauthorized" });
    expect(await sessionRows(id)).toHaveLength(0);
    expect(await all("select * from accounts where user_id = ?", id)).toHaveLength(0);
    expect(await userRow(id)).toMatchObject({ password_set: 0, email_verified: 0 });
  });

  test("staff invited again, here or by another organisation, keeps password and sessions", async () => {
    await env.DB.batch([
      env.DB.prepare("update users set password_set = 1, email_verified = 1 where id = 'usr_sam'"),
      session("ses_sam", "usr_sam"),
      credential("usr_sam", "h"),
    ]);
    const other = await insertOrg();
    const elsewhere = createTeamService(getDb(env), other, createMemoryMailer(), AUTH_URL);
    const input = { email: "usr_sam@x.io", name: "Sam", role: "member" };
    expect(await mk().svc.invite(input, admin)).toEqual({ ok: false, code: "already_active" });
    expect(await elsewhere.invite(input, actorOf("usr_admin", "Ada", "owner", other))).toMatchObject({ ok: true });
    expect(await userRow("usr_sam")).toMatchObject({ name: "usr_sam" });
    expect(await sessionRows("usr_sam")).toHaveLength(1);
    expect(await all("select * from accounts where user_id = 'usr_sam'")).toHaveLength(1);
    expect(await userRow("usr_sam")).toMatchObject({ password_set: 1, email_verified: 1 });
  });

  test("a customer cannot act as staff", async () => {
    await insertCustomer("cust2@example.com");
    await expect(requireActor(env, headersFor(await signIn("cust2@example.com")))).rejects.toMatchObject({ message: "no_organization" });
  });

  test("list reads users.last_sign_in_at, which outlives sessions; pendingLink only for pending members", async () => {
    await env.DB.prepare("update users set last_sign_in_at = ? where id = 'usr_sam'").bind(NOW - 1000).run();
    const { svc } = mk();
    const rows = await svc.list();
    expect(rows.find((r) => r.id === "usr_sam")!.lastSignIn).toBe(NOW - 1000);
    expect(rows.find((r) => r.id === "usr_admin")!.lastSignIn).toBeNull();
    const m = { email: "a@x.io", status: "active", passwordSet: false };
    expect(svc.pendingLink(m)).toContain("invited=1");
    expect(svc.pendingLink({ ...m, passwordSet: true })).toBeNull();
    expect(svc.pendingLink({ ...m, status: "removed" })).toBeNull();
  });

  test("after removal and re-invite the same row is reactivated and the old password fails", async () => {
    const { svc } = mk();
    const ctx = await (await createAuth(env)).$context;
    await env.DB.prepare(
      "insert into accounts (id, user_id, account_id, provider_id, password, created_at, updated_at) values ('acc_pw', 'usr_sam', 'usr_sam', 'credential', ?, ?, ?)",
    ).bind(await ctx.password.hash("old-password-1"), NOW, NOW).run();
    const login = () =>
      SELF.fetch(`${BASE}/sign-in/email`, {
        method: "POST",
        headers: { ...json, ...freshIp() },
        body: JSON.stringify({ email: "usr_sam@x.io", password: "old-password-1" }),
      });
    expect((await login()).status).toBe(200);

    expect(await svc.remove("usr_sam", admin)).toEqual({ removed: true });
    expect(await svc.invite({ email: "usr_sam@x.io", name: "Sam", role: "member" }, admin)).toMatchObject({ ok: true, sent: true });
    expect(await all("select id, status, password_set from users where email = 'usr_sam@x.io'")).toEqual([
      { id: "usr_sam", status: "active", password_set: 0 },
    ]);
    expect((await login()).status).toBeGreaterThanOrEqual(400);
  });
});

describe("roles in an organisation", () => {
  const roleOf = async (userId: string, org = TEST_ORG) =>
    (await all<{ role: string }>("select role from members where user_id = ? and organization_id = ?", userId, org))[0]?.role;

  test("an invite can give admin; an admin cannot give owner; unknown roles are refused", async () => {
    const { svc } = mk();
    const r = await svc.invite({ email: "a2@x.io", name: "A2", role: "admin" }, admin);
    expect(r.ok).toBe(true);
    const [u] = await all<{ id: string }>("select id from users where email = 'a2@x.io'");
    expect(await roleOf(u!.id)).toBe("admin");
    const plainAdmin = actorOf("usr_admin", "Ada", "admin");
    expect(await svc.invite({ email: "o@x.io", name: "O", role: "owner" }, plainAdmin)).toEqual({ ok: false, code: "role_not_grantable" });
    expect(await svc.invite({ email: "z@x.io", name: "Z", role: "wizard" }, admin)).toEqual({ ok: false, code: "unknown_role" });
    expect(await all("select * from users where email in ('o@x.io', 'z@x.io')")).toHaveLength(0);
  });

  test("changeRole updates, audits, and never removes the last owner", async () => {
    const { svc } = mk();
    expect(await svc.changeRole("usr_sam", "admin", admin)).toEqual({ ok: true });
    expect(await roleOf("usr_sam")).toBe("admin");
    expect(await all("select action from audit_log where target = 'usr_sam'")).toEqual([{ action: "member.role" }]);
    await env.DB.prepare("update members set role = 'admin' where user_id = 'usr_admin2'").run();
    expect(await svc.changeRole("usr_admin", "member", admin)).toEqual({ ok: false, code: "last_owner" });
    expect(await roleOf("usr_admin")).toBe("owner");
    expect(await svc.changeRole("usr_admin2", "owner", actorOf("usr_sam", "Sam", "admin"))).toEqual({ ok: false, code: "role_not_grantable" });
    expect(await svc.changeRole("usr_nobody", "member", admin)).toEqual({ ok: false, code: "not_found" });
  });

  test("a role deleted since still leaves the rest of the holder's roles binding", async () => {
    const { svc } = mk();
    const sam = actorOf("usr_sam", "Sam", "admin");
    // "owner,ghost": ghost has no row, but the owner part still counts, so an admin cannot touch this member.
    await env.DB.prepare("update members set role = 'owner,ghost' where user_id = 'usr_admin2'").run();
    expect(await svc.remove("usr_admin2", sam)).toEqual({ removed: false, reason: "role_not_grantable" });
    expect(await svc.changeRole("usr_admin2", "member", sam)).toEqual({ ok: false, code: "role_not_grantable" });
    expect(await roleOf("usr_admin2")).toBe("owner,ghost");
  });

  test("an account active in another organisation is added, not refused", async () => {
    const { svc } = mk();
    const other = "org_other";
    await env.DB.prepare("insert into organizations (id, name, slug, created_at) values (?, 'Other', 'other', ?)").bind(other, NOW).run();
    await env.DB.prepare("insert into members (id, organization_id, user_id, role, created_at) values ('mem_x', ?, 'usr_admin', 'owner', ?)").bind(other, NOW).run();
    const r = await createTeamService(getDb(env), other, createMemoryMailer(), AUTH_URL).invite({ email: "usr_sam@x.io", name: "Sam", role: "member" }, actorOf("usr_admin", "Ada", "owner", other));
    expect(r.ok).toBe(true);
    expect(await roleOf("usr_sam", other)).toBe("member");
    expect(await roleOf("usr_sam")).toBe("member");
    expect(await svc.invite({ email: "usr_sam@x.io", name: "Sam", role: "member" }, admin)).toEqual({ ok: false, code: "already_active" });
  });

  test("removal from one organisation keeps the password and sessions while another membership remains", async () => {
    const other = "org_keep";
    await env.DB.batch([
      env.DB.prepare("insert into organizations (id, name, slug, created_at) values (?, 'Keep', 'keep', ?)").bind(other, NOW),
      env.DB.prepare("insert into members (id, organization_id, user_id, role, created_at) values ('mem_k', ?, 'usr_sam', 'member', ?)").bind(other, NOW),
      env.DB.prepare("update users set password_set = 1 where id = 'usr_sam'"),
      session("ses_sam", "usr_sam"),
      credential("usr_sam", "h"),
    ]);
    expect(await mk().svc.remove("usr_sam", admin)).toEqual({ removed: true });
    expect(await userRow("usr_sam")).toMatchObject({ status: "active", password_set: 1 });
    expect(await sessionRows("usr_sam")).toHaveLength(1);
    expect(await all("select * from accounts")).toHaveLength(1);
    expect(await roleOf("usr_sam", other)).toBe("member");
  });
});
