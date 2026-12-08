import { env } from "cloudflare:test";
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { actorOf, memberStmt, orgStmt, TEST_ORG } from "../../../../test/helpers";
import { applyMigrations } from "../../../../test/migrate";
import { getDb } from "../../../db/client";
import { permissionsFor } from "../../auth/membership";
import { createRolesService } from "../service";

const NOW = Date.now();
const owner = actorOf("usr_o", "Olive", "owner");
const svc = (org = TEST_ORG) => createRolesService(getDb(env), org);

beforeAll(applyMigrations);

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("delete from audit_log"),
    env.DB.prepare("delete from organization_roles"),
    env.DB.prepare("delete from users"),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_o', 'Olive', 'o@x.io', 'active', ?, ?)").bind(NOW, NOW),
    env.DB.prepare("insert into users (id, name, email, status, created_at, updated_at) values ('usr_m', 'Max', 'm@x.io', 'active', ?, ?)").bind(NOW, NOW),
    orgStmt(),
    memberStmt("usr_o", "owner"),
    memberStmt("usr_m"),
  ]);
});

describe("roles", () => {
  test("built-ins are listed first and read-only", async () => {
    const roles = await svc().list();
    expect(roles.slice(0, 3).map((r) => [r.name, r.builtIn])).toEqual([["owner", true], ["admin", true], ["member", true]]);
    expect(roles.find((r) => r.name === "member")?.memberCount).toBe(1);
    expect(await svc().update("owner", ["team:create"], owner)).toEqual({ ok: false, code: "builtin_role" });
    expect(await svc().remove("admin", owner)).toEqual({ ok: false, code: "builtin_role" });
    expect(await svc().create("member", ["team:create"], owner)).toEqual({ ok: false, code: "builtin_role" });
  });

  test("a custom role grants exactly its permissions to its members", async () => {
    expect(await svc().create("shift-lead", ["team:create", "team:delete"], owner)).toEqual({ ok: true });
    await env.DB.prepare("update members set role = 'shift-lead' where user_id = 'usr_m'").run();
    expect(await permissionsFor(getDb(env), TEST_ORG, "shift-lead")).toEqual(["team:create", "team:delete"]);
    expect(await svc().update("shift-lead", ["team:create"], owner)).toEqual({ ok: true });
    expect(await permissionsFor(getDb(env), TEST_ORG, "shift-lead")).toEqual(["team:create"]);
  });

  test("names are checked, unique per organisation, and permissions must be real and held by the creator", async () => {
    expect(await svc().create("Bad Name!", ["team:create"], owner)).toEqual({ ok: false, code: "invalid" });
    expect(await svc().create("ok", ["team:fly" as never], owner)).toEqual({ ok: false, code: "invalid" });
    expect(await svc().create("ok", [], owner)).toEqual({ ok: false, code: "invalid" });
    expect(await svc().create("lead", ["team:create"], owner)).toEqual({ ok: true });
    expect(await svc().create("lead", ["team:create"], owner)).toEqual({ ok: false, code: "name_taken" });
    const member = actorOf("usr_m", "Max", "member");
    expect(await svc().create("boss", ["team:delete"], member)).toEqual({ ok: false, code: "role_not_grantable" });
  });

  test("a role still held by someone cannot be deleted", async () => {
    await svc().create("lead", ["team:create"], owner);
    await env.DB.prepare("update members set role = 'lead' where user_id = 'usr_m'").run();
    expect(await svc().remove("lead", owner)).toEqual({ ok: false, code: "role_in_use" });
    await env.DB.prepare("update members set role = 'member' where user_id = 'usr_m'").run();
    expect(await svc().remove("lead", owner)).toEqual({ ok: true });
    expect(await svc().remove("lead", owner)).toEqual({ ok: false, code: "not_found" });
  });

  // "_" is a LIKE wildcard: a_b must not count the holders of axb.
  test("a role name with an underscore counts only its own holders", async () => {
    await svc().create("a_b", ["team:create"], owner);
    await svc().create("axb", ["team:create"], owner);
    await env.DB.prepare("update members set role = 'member, axb' where user_id = 'usr_m'").run();
    const counts = Object.fromEntries((await svc().list()).map((r) => [r.name, r.memberCount]));
    expect(counts).toMatchObject({ a_b: 0, axb: 1, member: 1 });
    expect(await svc().remove("axb", owner)).toEqual({ ok: false, code: "role_in_use" });
    expect(await svc().remove("a_b", owner)).toEqual({ ok: true });
  });

  test("roles are per organisation", async () => {
    await svc().create("lead", ["team:create"], owner);
    await env.DB.prepare("insert or ignore into organizations (id, name, slug, created_at) values ('org_r2', 'R2', 'r2', ?)").bind(NOW).run();
    expect((await svc("org_r2").list()).map((r) => r.name)).not.toContain("lead");
  });
});

test("nobody edits or deletes a role holding permissions they lack", async () => {
  await svc().create("lead", ["team:create", "team:delete"], owner);
  const editor = { ...actorOf("usr_m", "Max", "member"), permissions: ["ac:update", "ac:delete", "team:create"] as never };
  expect(await svc().update("lead", ["team:create"], editor)).toEqual({ ok: false, code: "role_not_grantable" });
  expect(await svc().remove("lead", editor)).toEqual({ ok: false, code: "role_not_grantable" });
});
