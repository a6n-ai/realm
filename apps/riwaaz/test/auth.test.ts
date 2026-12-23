import { applyD1Migrations, env, type D1Migration } from "cloudflare:test";
import { beforeAll, expect, it } from "vitest";
import { createAuth } from "../src/lib/auth";

beforeAll(() => applyD1Migrations(env.DB, (env as typeof env & { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS));

const signIn = async (ip: string) =>
  (await createAuth(env)).handler(
    new Request("http://localhost/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": ip },
      body: JSON.stringify({ email: "nobody@example.com", password: "wrong-password" }),
    }),
  );

it("blocks the 11th sign-in attempt from one address and not another", async () => {
  for (let i = 0; i < 10; i++) expect((await signIn("10.0.0.1")).status).not.toBe(429);
  expect((await signIn("10.0.0.1")).status).toBe(429);
  expect((await signIn("10.0.0.2")).status).not.toBe(429);
});

it("refuses sign-up", async () => {
  const res = await (await createAuth(env)).handler(
    new Request("http://localhost/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "10.0.0.3" },
      body: JSON.stringify({ name: "x", email: "x@example.com", password: "long-enough-password" }),
    }),
  );
  expect(res.ok).toBe(false);
});
