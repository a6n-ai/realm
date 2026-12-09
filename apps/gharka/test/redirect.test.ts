import { env, SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { insertCustomer, insertUser, signIn } from "./helpers";
import { applyMigrations } from "./migrate";

beforeAll(applyMigrations);

const get = (path: string, cookie?: string) =>
  SELF.fetch(`http://app.localhost${path}`, { redirect: "manual", headers: cookie ? { cookie } : {} });

async function redirectOf(path: string, cookie?: string): Promise<URL> {
  const res = await get(path, cookie);
  expect(res.status).toBeGreaterThanOrEqual(300);
  expect(res.status).toBeLessThan(400);
  return new URL(res.headers.get("location")!, "http://app.localhost");
}

test("a signed-out visitor to a staff page is sent to login with the internal path", async () => {
  const to = await redirectOf("/staff/settings");
  expect(to.pathname).toBe("/login");
  expect(to.searchParams.get("redirect")).toBe("/app/staff/settings");
});

test("a customer is sent to the customer home", async () => {
  await insertCustomer("guard-customer@example.com");
  const cookie = await signIn("guard-customer@example.com");
  expect((await redirectOf("/staff/settings/members", cookie)).pathname).toBe("/home");
});

test("staff set a password before any staff page, then the page renders in the app shell", async () => {
  const id = await insertUser("guard-owner@example.com", "owner");
  await env.DB.prepare("update users set password_set = 0 where id = ?").bind(id).run();
  const cookie = await signIn("guard-owner@example.com");
  expect((await redirectOf("/staff/settings/members", cookie)).pathname).toBe("/set-password");

  await env.DB.prepare("update users set password_set = 1 where id = ?").bind(id).run();
  for (const [page, text] of [["members", "guard-owner@example.com"], ["roles", "Create role"], ["teams", "Create team"], ["account", "Change password"], ["general", "Organisation name"], ["lead-sources", "New source"], ["owner-assignment", "New leads"], ["", "Search settings"]]) {
    const res = await get(`/staff/settings${page ? `/${page}` : ""}`, cookie);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(text);
    expect(html).toContain('<body class="admin-ui">');
    expect(html).toContain('href="/staff/settings"');
  }
  expect((await redirectOf("/staff", cookie)).pathname).toBe("/staff/overview");
});

test("the app root and customer home send each visitor to their own place", async () => {
  expect((await redirectOf("/")).pathname).toBe("/login");
  expect((await redirectOf("/home")).pathname).toBe("/login");

  await insertCustomer("home-customer@example.com");
  const customer = await signIn("home-customer@example.com");
  expect((await redirectOf("/", customer)).pathname).toBe("/home");
  expect((await redirectOf("/signup", customer)).pathname).toBe("/home");
  const home = await (await get("/home", customer)).text();
  expect(home).toContain('data-page="app-home"');
  expect(home).toContain("home-customer@example.com");
  expect(home).toContain("Sign out");
  expect(home).not.toContain("admin-ui");

  await insertUser("home-staff@example.com", "member");
  const staff = await signIn("home-staff@example.com");
  expect((await redirectOf("/", staff)).pathname).toBe("/staff");
  expect((await redirectOf("/home", staff)).pathname).toBe("/staff");
});

test("sign-up is open to a visitor, linked from login, and off without a Turnstile site key", async () => {
  const signup = await (await get("/signup")).text();
  expect(signup).toContain('data-page="app-signup"');
  expect(signup).toContain("Sign-up is not available right now.");
  const login = await (await get("/login")).text();
  expect(login).toContain('href="/signup"');
  // Sign-in pages share the staff look (a6n, Relay); customer home and public pages do not (asserted here and below).
  for (const html of [signup, login]) expect(html).toContain('<body class="admin-ui">');
});

test("public pages never take the admin class", async () => {
  expect(await (await SELF.fetch("http://localhost/")).text()).not.toContain("admin-ui");
});
