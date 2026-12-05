import { createHash } from "node:crypto";
import postgres from "postgres";
import { expect, test, type APIResponse, type PlaywrightWorkerArgs } from "@playwright/test";
import { assertDisposableDb } from "../../db/disposable-db";
import { apiSignIn, customerCreds } from "../helpers/auth";

// Cookies better-auth sets while a handler or a server action runs have to reach the browser.
const BUILDS = { next: "http://localhost:8787", start: "http://localhost:8788" };

/** A new account with the seeded customer's password, and a pending staff invitation for it. */
async function invitedStaff() {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  const tag = `e2e_invite_${Date.now()}`;
  const creds = { email: `${tag}@tiffingrab.ca`, password: customerCreds().password };
  try {
    const [user] = await sql`insert into users select (jsonb_populate_record(null::users, to_jsonb(u) || jsonb_build_object(
        'id', next_id(), 'public_id', ${tag}::text, 'email', ${creds.email}::text, 'phone', null, 'username', null,
        'display_username', null, 'referral_code', null, 'stripe_customer_id', null))).*
      from users u where u.email = ${customerCreds().email} returning id`;
    await sql`insert into account (public_id, account_id, provider_id, user_id, password)
      select ${tag}, ${String(user!.id)}, 'credential', ${user!.id}, a.password
      from account a join users u on u.id = a.user_id where u.email = ${customerCreds().email} and a.provider_id = 'credential'`;
    const [invitation] = await sql`insert into invitation (organization_id, email, role, expires_at, inviter_id)
      select m.organization_id, ${creds.email}, 'member', now() + interval '1 day', m.user_id
      from member m join users u on u.id = m.user_id where u.email = 'info@foodmonks.ca' order by m.organization_id limit 1 returning id`;
    expect(invitation, "the seed admin belongs to a franchise").toBeTruthy();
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

/** The code the app just mailed. Only its hash is stored, and six digits are quick to try. */
async function mailedCode(email: string) {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  const [row] = await sql`select value from verification where identifier = ${`sign-in-otp-${email}`} order by created_at desc limit 1`.finally(() => sql.end());
  const stored = (row?.value as string | undefined)?.split(":")[0];
  for (let n = 0; n < 1_000_000; n++) {
    const code = String(n).padStart(6, "0");
    if (createHash("sha256").update(code).digest("base64url") === stored) return code;
  }
  throw new Error("no six-digit code matches the stored hash");
}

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
