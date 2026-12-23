import { SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { applyMigrations } from "../../../../test/migrate";
import { BASE, json } from "../../../../test/helpers";

beforeAll(applyMigrations);

const attempt = (ip: string) =>
  SELF.fetch(`${BASE}/sign-in/email`, {
    method: "POST",
    headers: { ...json, "cf-connecting-ip": ip },
    body: JSON.stringify({ email: "nobody@riwaaz.test", password: "not-the-password-1" }),
  });

// Workers share no memory, so the limiter counts in D1; one address cannot guess forever.
test("the 11th sign-in from one address in ten minutes is refused, another address is not", async () => {
  for (let i = 0; i < 10; i++) expect((await attempt("10.9.0.1")).status).not.toBe(429);
  expect((await attempt("10.9.0.1")).status).toBe(429);
  expect((await attempt("10.9.0.2")).status).not.toBe(429);
});
