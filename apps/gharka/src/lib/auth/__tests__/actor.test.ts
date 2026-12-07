import { env } from "cloudflare:test";
import { beforeAll, describe, expect, test } from "vitest";
import { applyMigrations } from "../../../../test/migrate";
import { addMember, freshId, headersFor, insertOrg, insertUser, signIn, TEST_ORG } from "../../../../test/helpers";
import { ConsoleError, requireActor } from "../actor";

beforeAll(applyMigrations);

const rejects = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error("expected rejection");
};

describe("requireActor", () => {
  test("401 without a session", async () => {
    const err = await rejects(requireActor(env, new Headers(), {}));
    expect(err).toBeInstanceOf(ConsoleError);
    expect((err as ConsoleError).status).toBe(401);
    expect((err as ConsoleError).message).toBe("unauthorized");
  });

  test("403 for a member on invitation:create", async () => {
    const email = `member-${freshId()}@gharka.test`;
    await insertUser(email, "member");
    const headers = headersFor(await signIn(email));
    const err = await rejects(requireActor(env, headers, { permission: "invitation:create" }));
    expect((err as ConsoleError).status).toBe(403);
    expect((err as ConsoleError).message).toBe("forbidden");
  });

  test("403 for a write with a foreign Origin", async () => {
    const email = `admin-${freshId()}@gharka.test`;
    await insertUser(email, "admin");
    const headers = headersFor(await signIn(email));
    headers.set("origin", "https://evil.test");
    const err = await rejects(requireActor(env, headers, { permission: "invitation:create", write: true }));
    expect((err as ConsoleError).status).toBe(403);
    expect((err as ConsoleError).message).toBe("bad_origin");
  });

  test("403 password_required for staff with no password set", async () => {
    const email = `pending-${freshId()}@gharka.test`;
    const id = await insertUser(email, "admin");
    await env.DB.prepare("update users set password_set = 0 where id = ?").bind(id).run();
    const err = await rejects(requireActor(env, headersFor(await signIn(email)), {}));
    expect((err as ConsoleError).status).toBe(403);
    expect((err as ConsoleError).message).toBe("password_required");
  });

  test("admin with matching Origin gets an Actor", async () => {
    const email = `admin-${freshId()}@gharka.test`;
    const id = await insertUser(email, "admin");
    const headers = headersFor(await signIn(email));
    headers.set("origin", "http://app.localhost");
    await expect(requireActor(env, headers, { permission: "invitation:create", write: true })).resolves.toMatchObject({
      userId: id,
      name: email,
      organizationId: TEST_ORG,
      role: "admin",
      permissions: expect.arrayContaining(["invitation:create", "team:create"]),
    });
  });
});

describe("organisation membership", () => {
  test("a custom role's permissions are honoured", async () => {
    const email = `lead-${freshId()}@gharka.test`;
    const id = await insertUser(email, "member", "removed");
    await env.DB.prepare("update users set status = 'active', password_set = 1 where id = ?").bind(id).run();
    const org = await insertOrg();
    await env.DB.prepare("insert into organization_roles (id, organization_id, role, permission, created_at) values (?, ?, 'lead', ?, ?)")
      .bind(`orl_${freshId()}`, org, JSON.stringify({ invitation: ["create"] }), Date.now())
      .run();
    await addMember(id, org, "lead");
    const headers = headersFor(await signIn(email));
    await expect(requireActor(env, headers, { permission: "invitation:create" })).resolves.toMatchObject({ organizationId: org, role: "lead" });
    const err = await rejects(requireActor(env, headers, { permission: "team:create" }));
    expect((err as ConsoleError).status).toBe(403);
  });

  test("a person with no organisation gets no_organization", async () => {
    const email = `none-${freshId()}@gharka.test`;
    const id = await insertUser(email, "member");
    const headers = headersFor(await signIn(email));
    await env.DB.prepare("delete from members where user_id = ?").bind(id).run();
    const err = await rejects(requireActor(env, headers, {}));
    expect((err as ConsoleError).status).toBe(409);
    expect((err as ConsoleError).message).toBe("no_organization");
  });
});
