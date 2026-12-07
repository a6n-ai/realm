import { env } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { applyMigrations } from "../../../../test/migrate";
import { freshId, headersFor, insertUser, signIn, TEST_ORG } from "../../../../test/helpers";
import { loadShell } from "../shell";

beforeAll(applyMigrations);

test("signed out is null", async () => {
  expect(await loadShell(env, new Headers())).toBeNull();
});

test("staff get their organisation and may grant no role above their own", async () => {
  const email = `s-${freshId()}@gharka.test`;
  await insertUser(email, "admin");
  const shell = await loadShell(env, headersFor(await signIn(email)));
  expect(shell).toMatchObject({ organization: { id: TEST_ORG, name: "Test org" }, role: "admin" });
  expect(shell?.grantableRoles.map((r) => r.name)).toEqual(["admin", "member"]);
});

test("a customer has no organisation, permissions or grantable roles", async () => {
  const email = `c-${freshId()}@gharka.test`;
  const id = await insertUser(email, "member");
  await env.DB.prepare("delete from members where user_id = ?").bind(id).run();
  expect(await loadShell(env, headersFor(await signIn(email)))).toMatchObject({
    user: { id, email, passwordSet: false, activeOrganizationId: null },
    organization: null,
    role: null,
    permissions: [],
    grantableRoles: [],
  });
});
