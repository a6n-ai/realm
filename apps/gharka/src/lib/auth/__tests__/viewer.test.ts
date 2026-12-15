import { env } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { applyMigrations } from "../../../../test/migrate";
import { freshId, headersFor, insertCustomer, insertUser, signIn } from "../../../../test/helpers";
import { loadViewer } from "../viewer";

beforeAll(applyMigrations);

const HOME = "http://app.localhost/";

test("signed out is null", async () => {
  expect(await loadViewer(env, new Headers())).toBeNull();
});

test("a customer gets their name, no image and the app host link, nothing else", async () => {
  const email = `c-${freshId()}@gharka.test`;
  await insertCustomer(email);
  expect(await loadViewer(env, headersFor(await signIn(email)))).toEqual({ name: email, image: null, href: HOME });
});

test("staff get the same link: the app index sends them to their own landing page", async () => {
  const email = `s-${freshId()}@gharka.test`;
  await insertUser(email, "admin");
  expect(await loadViewer(env, headersFor(await signIn(email)))).toEqual({ name: email, image: null, href: HOME });
});

test("an https image passes through; any other scheme is dropped", async () => {
  const email = `i-${freshId()}@gharka.test`;
  const id = await insertCustomer(email);
  const cookie = await signIn(email);
  await env.DB.prepare("update users set image = ? where id = ?").bind("https://cdn.example/a.png", id).run();
  expect((await loadViewer(env, headersFor(cookie)))?.image).toBe("https://cdn.example/a.png");
  await env.DB.prepare("update users set image = ? where id = ?").bind("javascript:alert(1)", id).run();
  expect((await loadViewer(env, headersFor(cookie)))?.image).toBeNull();
});

test("a failed lookup is null, not an error", async () => {
  const broken = { ...env, DB: new Proxy(env.DB, { get: () => () => Promise.reject(new Error("d1 down")) }) } as typeof env;
  expect(await loadViewer(broken, headersFor("gharka.session_token=abc"))).toBeNull();
});
