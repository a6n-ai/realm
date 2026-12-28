import { env, SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { insertCustomer, insertOrg, insertUser, signIn } from "./helpers";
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
  for (const [path, text] of [
    ["/staff/organization", "Business details"],
    ["/staff/organization/members", "guard-owner@example.com"],
    ["/staff/organization/roles", "Create role"],
    ["/staff/organization/teams", "Create team"],
    ["/staff/settings/account", "Change password"],
    ["/staff/settings/lead-sources", "New source"],
    ["/staff/kitchen/catalog/order-periods", "New period"],
    ["/staff/settings/owner-assignment", "New leads"],
    ["/staff/settings/catalogue-guide", "Three questions, one catalogue"],
    ["/staff/settings", "Search settings"],
    ["/staff/settings/integrations", 'href="/staff/settings/integrations/stripe"'],
    ["/staff/settings/integrations/cash", "Accept cash on delivery"],
    ["/staff/settings/integrations/stripe", "Connect Stripe"],
  ]) {
    const res = await get(path, cookie);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(text);
    expect(html).toContain('<body class="admin-ui">');
    expect(html).toContain(`href="/staff/${path.split("/")[2]}"`);
  }
  // The page title is the current tab.
  for (const [path, title] of [["", "Details"], ["/members", "Members"], ["/roles", "Roles"], ["/teams", "Teams"]]) {
    expect(await (await get(`/staff/organization${path}`, cookie)).text()).toContain(`>${title}</h1>`);
  }
  expect((await redirectOf("/staff", cookie)).pathname).toBe("/staff/overview");
});

test("each old organisation URL redirects to its new one with the search kept", async () => {
  await insertUser("moved-owner@example.com", "owner");
  const cookie = await signIn("moved-owner@example.com");
  for (const [from, to] of [
    ["members", "/staff/organization/members"],
    ["roles", "/staff/organization/roles"],
    ["teams", "/staff/organization/teams"],
  ]) {
    const url = await redirectOf(`/staff/settings/${from}?q=ann&role=member`, cookie);
    expect(url.pathname).toBe(to);
    expect(url.search).toBe("?q=ann&role=member");
  }
  expect(await (await get("/staff/settings/general", cookie)).text()).toContain(">General</h1>");
});

test("a signed-out visitor to a customer page signs in first, then returns to the same place", async () => {
  for (const [path, back] of [
    ["/account?section=security", "/app/account?section=security"],
    ["/finances?tab=bills", "/app/finances?tab=bills"],
    ["/deliveries/ord_1", "/app/deliveries/ord_1"],
    ["/support?ticket=new", "/app/support?ticket=new"],
    ["/support/tkt_1", "/app/support/tkt_1"],
  ]) {
    const to = await redirectOf(path!);
    expect(to.pathname).toBe("/login");
    expect(to.searchParams.get("redirect")).toBe(back);
  }
});

test("the app root and customer home send each visitor to their own place", async () => {
  expect((await redirectOf("/")).pathname).toBe("/login");
  // One sign-in page for everyone, in the public look.
  expect((await redirectOf("/home")).pathname).toBe("/login");
  const signedOut = await (await get("/login")).text();
  expect(signedOut).toContain("Email me a code");
  expect(signedOut).not.toContain("admin-ui");

  // The kitchen the customer app serves.
  await insertOrg("gharka");
  await insertCustomer("home-customer@example.com");
  const customer = await signIn("home-customer@example.com");
  expect((await redirectOf("/", customer)).pathname).toBe("/home");
  const home = await (await get("/home", customer)).text();
  expect(home).toContain('data-page="app-home"');
  expect(home).toContain("home-customer@example.com");
  expect(home).toContain('aria-label="Primary"');
  // The weekly menu sits under More; no floating shortcut to it.
  expect(home).not.toContain("This week&#x27;s menu");
  expect(home).not.toContain("admin-ui");
  expect(await (await get("/account", customer)).text()).toContain("Sign out");
  expect(await (await get("/support", customer)).text()).toContain("How can we help?");
  expect(signedOut).not.toContain('aria-label="Primary"');

  // Signed in with an address nobody has confirmed: home and login must not send them back and forth.
  await env.DB.prepare("update users set email_verified = 0 where email = 'home-customer@example.com'").run();
  const unverified = await get("/home", customer);
  expect(unverified.status).toBe(200);
  expect(await unverified.text()).toContain("We could not set up this account");
  expect((await redirectOf("/support", customer)).pathname).toBe("/home");

  await insertUser("home-staff@example.com", "member");
  const staff = await signIn("home-staff@example.com");
  expect((await redirectOf("/", staff)).pathname).toBe("/staff");
  expect((await redirectOf("/home", staff)).pathname).toBe("/staff");
});

test("there is no sign-up page: an account is made inside the plan flow", async () => {
  const to = await redirectOf("/signup");
  expect(to.pathname).toBe("/plan");
  expect(to.host).toBe("localhost");
  const login = await (await get("/login")).text();
  expect(login).not.toContain('href="/signup"');
  expect(login).toContain('href="http://localhost/plan"');
  // The way back to the website: wordmark and Home, plus the legal pages. All on the public host.
  for (const path of ["/", "/terms", "/privacy"]) expect(login, path).toContain(`href="http://localhost${path}"`);
  // Sign-in pages wear the public website's look, so neither the staff nor the customer-app class.
  expect(login).toContain("<body>");
});

test("the old subscribe link carries the choices to the public stepper's account step", async () => {
  let to = await redirectOf("/subscribe?plan=balanced&portion=medium&meals=full&days=6&start=2026-12-14");
  // The router first rewrites the query with `legacy`, on the app host.
  if (to.host === "app.localhost") to = await redirectOf(`${to.pathname}${to.search}`);
  expect(to.host).toBe("localhost");
  expect(to.pathname).toBe("/plan");
  expect(to.searchParams.get("step")).toBe("4");
  // The old day count cannot be kept, so the stepper is told to say the picks changed.
  expect(to.searchParams.get("legacy")).toBe("true");
});

test("the catalog, not Settings, lists Order periods and Portion sizes", async () => {
  await insertUser("periods-owner@example.com", "owner");
  const cookie = await signIn("periods-owner@example.com");
  expect(await (await get("/staff/settings", cookie)).text()).not.toContain("Order periods");
  const catalog = await get("/staff/kitchen/catalog", cookie);
  expect(catalog.status).toBe(200);
  const html = await catalog.text();
  expect(html).toContain("Order periods");
  expect(html).toContain("Portion sizes");
});

test("public pages never take the admin class", async () => {
  expect(await (await SELF.fetch("http://localhost/")).text()).not.toContain("admin-ui");
});

test("catalog discounts shows one header, not the weekly menus one", async () => {
  await insertUser("discounts-owner@example.com", "owner");
  const html = await (await get("/staff/kitchen/catalog/discounts", await signIn("discounts-owner@example.com"))).text();
  expect(html).not.toContain("Weekly menus");
});
