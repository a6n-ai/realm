import path from "node:path";
import { expect, test, type APIResponse, type PlaywrightWorkerArgs } from "@playwright/test";
import { apiSignIn } from "../helpers/auth";
import { adminOrganization, copyOfCustomer, mailedCode, throwawayDb } from "../helpers/staff";

// Cookies better-auth sets while a handler or a server action runs have to reach the browser.
const BUILDS = { next: "http://localhost:8787", start: "http://localhost:8788" };

/** A new account with the seeded customer's password, and a pending staff invitation for it. */
async function invitedStaff() {
  const sql = throwawayDb();
  try {
    const { creds } = await copyOfCustomer(sql, `e2e_invite_${Date.now()}`);
    const { organization_id, user_id } = await adminOrganization(sql);
    const [invitation] = await sql`insert into invitation (organization_id, email, role, expires_at, inviter_id)
      values (${organization_id}, ${creds.email}, 'member', now() + interval '1 day', ${user_id}) returning id`;
    return { creds, invitationId: invitation!.id as string };
  } finally {
    await sql.end();
  }
}

const cookiesOf = (res: APIResponse) => res.headersArray().filter((h) => h.name.toLowerCase() === "set-cookie").map((h) => h.value);

async function complete(playwright: PlaywrightWorkerArgs["playwright"], baseURL: string, invitation: (own: string) => string) {
  const { creds, invitationId } = await invitedStaff();
  // Sign-in is rate limited by this header, and these tests sign in several times in a row.
  const ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.7`;
  const ctx = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { origin: baseURL, "cf-connecting-ip": ip } });
  await apiSignIn(ctx, creds);
  const res = await ctx.get(`/accept-invitation/${invitation(invitationId)}/complete`, { maxRedirects: 0 });
  const reply = { status: res.status(), location: new URL(res.headers().location ?? "/", baseURL).pathname + new URL(res.headers().location ?? "/", baseURL).search, cookies: cookiesOf(res) };
  await ctx.dispose();
  return reply;
}

const names = (cookies: string[]) => cookies.map((c) => c.split("=")[0]).sort();
const cleared = (cookies: string[]) => cookies.filter((c) => /max-age=0/i.test(c)).map((c) => c.split("=")[0]).sort();

test("accepting a staff invitation answers with the same cookies as on Next", async ({ playwright }) => {
  const next = await complete(playwright, BUILDS.next, (id) => id);
  const start = await complete(playwright, BUILDS.start, (id) => id);
  expect(next.status).toBe(307);
  expect(start).toMatchObject({ status: 307, location: next.location });
  expect(next.location).toBe("/set-password");
  expect(names(start.cookies)).toEqual(names(next.cookies));
});

test("a refused invitation signs the visitor out on the reply, as on Next", async ({ playwright }) => {
  const next = await complete(playwright, BUILDS.next, () => "no-such-invitation");
  const start = await complete(playwright, BUILDS.start, () => "no-such-invitation");
  expect(start).toMatchObject({ status: 307, location: next.location });
  expect(cleared(next.cookies).some((n) => /session/.test(n!))).toBe(true);
  expect(cleared(start.cookies)).toEqual(cleared(next.cookies));
});

// The action signs the invitee in server-side, so its session cookie travels the same way.
for (const [build, baseURL] of Object.entries(BUILDS)) {
  test(`an invitee signs in through the invitation page and keeps the session (${build})`, async ({ browser }) => {
    const { creds, invitationId } = await invitedStaff();
    const ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.8`;
    const context = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { "cf-connecting-ip": ip } });
    const page = await context.newPage();
    await page.goto(`/accept-invitation/${invitationId}`);
    const code = page.getByLabel("Verification code").first();
    // Typing before the page hydrates is lost, so fill and send until the code field is there.
    await expect(async () => {
      await page.getByLabel("Email").fill(creds.email);
      await page.getByRole("button", { name: "Send code" }).click();
      await expect(code).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
    // Typing the sixth digit submits by itself.
    await code.pressSequentially(await mailedCode(creds.email));
    await page.waitForURL(/\/set-password/, { timeout: 30_000 });
    expect((await context.cookies()).map((c) => c.name)).toEqual(expect.arrayContaining(["tiffingrab.session_token"]));
    expect((await (await context.request.get("/api/auth/get-session")).json())?.user.email).toBe(creds.email);
    await context.close();
  });
}

// A new hire's whole path: invited from the dashboard, no password until they choose one.
for (const [build, baseURL] of Object.entries(BUILDS)) {
  test(`a new person invited from the dashboard sets a password and signs in with it (${build})`, async ({ browser, playwright }) => {
    const creds = { email: `e2e-hire-${build}-${Date.now()}@example.com`, password: `Hire-${Date.now()}-x!` };
    const headers = { "cf-connecting-ip": `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.10` };
    const sql = throwawayDb();
    try {
      const admin = await browser.newContext({ baseURL, storageState: path.join(process.cwd(), "e2e/.auth/admin.json") });
      const desk = await admin.newPage();
      await desk.goto("/dashboard/organization/members");
      const dialog = desk.getByRole("dialog", { name: "Invite user" });
      await expect(async () => {
        await desk.getByRole("button", { name: /^Invite/ }).first().click({ timeout: 3_000 });
        await expect(dialog).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 30_000 });
      await dialog.getByLabel("Name").fill("E2E Hire");
      await dialog.getByLabel("Email").fill(creds.email);
      await dialog.getByRole("button", { name: "Send invite" }).click();
      await expect(dialog).toBeHidden({ timeout: 30_000 });
      await admin.close();
      const [invitation] = await sql`select id from invitation where email = ${creds.email} and status = 'pending'`;

      const context = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: headers });
      const page = await context.newPage();
      await page.goto(`/accept-invitation/${invitation!.id}`);
      const code = page.getByLabel("Verification code").first();
      await expect(async () => {
        await page.getByLabel("Email").fill(creds.email);
        await page.getByRole("button", { name: "Send code" }).click();
        await expect(code).toBeVisible({ timeout: 3_000 });
      }).toPass({ timeout: 30_000 });
      await code.pressSequentially(await mailedCode(creds.email));
      await page.waitForURL(/\/set-password/, { timeout: 30_000 });
      await expect(async () => {
        await page.getByLabel("New password", { exact: true }).fill(creds.password);
        await page.getByLabel("Confirm password", { exact: true }).fill(creds.password);
        await page.locator('form button[type="submit"]').click({ timeout: 3_000 });
        await page.waitForURL((url) => !url.pathname.startsWith("/set-password"), { timeout: 10_000 });
      }).toPass({ timeout: 40_000 });
      await context.close();

      const fresh = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { ...headers, origin: baseURL } });
      await apiSignIn(fresh, creds);
      await fresh.dispose();
    } finally {
      await sql`delete from member where user_id in (select id from users where email = ${creds.email})`;
      await sql`delete from invitation where email = ${creds.email}`;
      await sql.end();
    }
  });
}
