import { env } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { applyMigrations } from "../../test/migrate";
import { seedSql } from "./seed-sql";

beforeAll(applyMigrations);

const run = async (input: Parameters<typeof seedSql>[0]) => {
  for (const s of seedSql(input)) await env.DB.prepare(s).run();
};
const owners = async (email: string) =>
  (
    await env.DB.prepare(
      "SELECT o.slug, o.name AS org, u.name, u.status, m.role FROM members m JOIN users u ON u.id = m.user_id JOIN organizations o ON o.id = m.organization_id WHERE u.email = ?",
    )
      .bind(email)
      .all()
  ).results;

test("values are quoted, the email is lowercased and every statement tolerates a rerun", () => {
  const sql = seedSql({ orgName: "Ribbons & Riwaaz", email: "O'Brien@x.test", name: "O'Brien", now: 1 }).join(";");
  expect(sql).toContain("o''brien@x.test");
  expect(sql).toContain("O''Brien");
  expect(seedSql({ orgName: "Ribbons & Riwaaz", email: "a@x.test", name: "A", now: 1 }).every((s) => /OR IGNORE|ON CONFLICT/.test(s))).toBe(true);
});

test("seeding twice leaves one organisation and one owner membership", async () => {
  const input = { orgName: "Ribbons & Riwaaz", email: "O'Brien@x.test", name: "O'Brien", now: 1 };
  await run(input);
  await run(input);
  expect(await owners("o'brien@x.test")).toEqual([{ slug: "riwaaz", org: "Ribbons & Riwaaz", name: "O'Brien", status: "active", role: "owner" }]);
  expect((await env.DB.prepare("SELECT count(*) AS n FROM organizations").first<{ n: number }>())!.n).toBe(1);
});

test("an existing member becomes owner and a removed account is reactivated", async () => {
  await env.DB.prepare(
    "INSERT INTO users (id, name, email, status, password_set, created_at, updated_at) VALUES ('usr_gone', 'Old', 'gone@x.test', 'removed', 1, 1, 1)",
  ).run();
  await run({ orgName: "Ribbons & Riwaaz", email: "gone@x.test", name: "Back", now: 2 });
  await env.DB.prepare("UPDATE members SET role = 'member' WHERE user_id = 'usr_gone'").run();
  await run({ orgName: "Ribbons & Riwaaz", email: "gone@x.test", name: "Ignored", now: 3 });
  expect(await owners("gone@x.test")).toEqual([{ slug: "riwaaz", org: "Ribbons & Riwaaz", name: "Back", status: "active", role: "owner" }]);
});

test("a name chosen at an unverified sign-up is replaced, a verified one is kept", async () => {
  for (const [id, email, verified] of [["usr_squat", "squat@x.test", 0], ["usr_real", "real@x.test", 1]] as const) {
    await env.DB.prepare(
      "INSERT INTO users (id, name, email, status, password_set, email_verified, created_at, updated_at) VALUES (?, 'Stranger', ?, 'active', 1, ?, 1, 1)",
    )
      .bind(id, email, verified)
      .run();
    await run({ orgName: "Ribbons & Riwaaz", email, name: "Owner", now: 4 });
  }
  expect(await owners("squat@x.test")).toMatchObject([{ name: "Owner", status: "active" }]);
  expect(await owners("real@x.test")).toMatchObject([{ name: "Stranger" }]);
  // Only the name moves for an account that was not removed.
  expect(await env.DB.prepare("SELECT password_set FROM users WHERE id = 'usr_squat'").first()).toEqual({ password_set: 1 });
});
