import { generateKeyPairSync, randomBytes } from "node:crypto";
import type { Page, Response } from "@playwright/test";
import postgres from "postgres";
import { assertDisposableDb } from "../../db/disposable-db";
import { test, expect } from "../fixtures";

// Settings pages that hold secrets: each loads and saves, and none of them sends a stored secret to the browser.
test.describe.configure({ mode: "serial" });

const S = "/dashboard/settings";
// Built at run time: the secret scan reads every branch.
const canary = (tag: string) => `canary${tag}${randomBytes(12).toString("hex")}`;
const planted: Record<string, string> = {};
let original: unknown;

async function withDb<T>(run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  try {
    return await run(sql);
  } finally {
    await sql.end();
  }
}
const readConfig = () => withDb(async (sql) => (await sql`select integrations_config as cfg from app limit 1`)[0]!.cfg as Record<string, unknown> | null);
const writeConfig = (cfg: unknown) => withDb(async (sql) => void (await sql`update app set integrations_config = ${sql.json(cfg as never)}`));

async function open(page: Page, path: string, heading: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible({ timeout: 30_000 });
  // Realtime polling never goes idle; a short settle is enough for the forms to hydrate.
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});
}

// Next draws app/not-found; TanStack still draws the router's default.
const notFoundText = /page you asked for is not here|^not found$/i;
const posted = (r: Response) => r.request().method() === "POST" && !r.url().includes("/api/");

test.afterAll(async () => {
  if (original !== undefined) await writeConfig(original);
});

test("stripe settings answer not found until the plugin is installed", async ({ page }) => {
  await page.goto(`${S}/payments/stripe`);
  await expect(page.getByText(notFoundText).first()).toBeVisible({ timeout: 30_000 });
});

test("integrations: a plugin installs from the marketplace", async ({ page }) => {
  original = await readConfig();
  planted.cloverAccess = canary("cla");
  planted.cloverRefresh = canary("clr");
  planted.cloverApi = canary("clk");
  planted.cloverEcommerce = canary("cle");
  planted.stripeSealed = canary("sts");
  planted.stripeWebhook = canary("stw");
  planted.stripePublishable = canary("stp");
  const sealed = (ct: string) => ({ v: 1, iv: "AAAAAAAAAAAAAAAA", tag: "AAAAAAAAAAAAAAAAAAAAAA==", ct });
  const { google: _google, ...rest } = (original ?? {}) as Record<string, unknown>;
  await writeConfig({
    ...rest,
    clover: {
      installed: true,
      connected: true,
      merchantId: "E2ECLOVER",
      authMode: "oauth",
      tokens: { accessToken: planted.cloverAccess, refreshToken: planted.cloverRefresh, accessTokenExpiration: 4_000_000_000, refreshTokenExpiration: 4_000_000_000 },
      apiToken: planted.cloverApi,
      ecommercePrivateToken: planted.cloverEcommerce,
    },
    stripe: { installed: true, accountId: "acct_e2e", secretKey: sealed(planted.stripeSealed), webhookSecret: sealed(planted.stripeWebhook), publishableKey: planted.stripePublishable },
  });

  await open(page, `${S}/integrations`, "Plugin marketplace");
  const card = page.locator('[data-slot="card"]').filter({ has: page.getByRole("heading", { level: 3, name: "Google", exact: true }) });
  await card.getByRole("button", { name: "Install" }).click();
  // Without a reload: the install refreshes the page's data.
  await expect(card.getByRole("button", { name: "More for Google" })).toBeVisible({ timeout: 30_000 });
});

test("integrations: the old tab addresses lead on", async ({ page }) => {
  await page.goto(`${S}/integrations/plugins`);
  await expect(page).toHaveURL(new RegExp(`${S}/integrations$`), { timeout: 30_000 });
  await page.goto(`${S}/integrations/payments`);
  await expect(page).toHaveURL(new RegExp(`${S}/payments$`), { timeout: 30_000 });
});

test("google: an uploaded key file is saved", async ({ page }) => {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
  // A stretch of the key itself, past the header every RSA key shares.
  planted.googleKey = privateKey.split("\n").slice(6, -2).join(" ").match(/[A-Za-z0-9]{20,}/)![0];
  const file = { type: "service_account", project_id: "e2e-project-1", client_email: "e2e@e2e-project-1.iam.gserviceaccount.com", private_key: privateKey };
  await open(page, `${S}/google`, "Google");
  await page.locator("#google-key").setInputFiles({ name: "key.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
  await expect(page.getByText("Google key saved").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("e2e-project-1", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
});

test("meta pixel and google analytics: secrets are saved", async ({ page }) => {
  planted.metaToken = canary("mat");
  planted.metaVerify = canary("mvt");
  planted.metaPage = canary("mpt");
  planted.metaApp = canary("mas");
  planted.gaSecret = canary("gas");
  await open(page, `${S}/meta-pixel`, "Meta Pixel");
  await page.getByLabel("Pixel ID").fill("123456789012345");
  await page.getByLabel("Conversions API access token").fill(planted.metaToken);
  await page.getByLabel("Leadgen verify token").fill(planted.metaVerify);
  await page.getByLabel("Page access token").fill(planted.metaPage);
  await page.getByLabel("App secret").fill(planted.metaApp);
  await page.getByRole("button", { name: /^save/i }).first().click();
  await expect(page.getByText("Meta Pixel saved").first()).toBeVisible({ timeout: 30_000 });
  await open(page, `${S}/google-analytics`, "Google Analytics");
  await page.getByLabel("Measurement ID").fill("G-E2ESECRET1");
  await page.getByLabel("Measurement Protocol API secret").fill(planted.gaSecret);
  await page.getByRole("button", { name: /^save/i }).first().click();
  await expect(page.getByText("Google Analytics saved").first()).toBeVisible({ timeout: 30_000 });
});

test("no settings page sends a stored secret to the browser", async ({ page, baseURL }, testInfo) => {
  test.setTimeout(240_000);
  // Every sealed value as stored, beside the plain ones planted above.
  const stored: string[] = [];
  const walk = (v: unknown) => {
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (typeof o.ct === "string" && o.ct.length >= 16) stored.push(o.ct);
    Object.values(o).forEach(walk);
  };
  walk(await readConfig());
  expect(stored.length, "sealed values were stored").toBeGreaterThanOrEqual(4);

  const bodies: Promise<{ url: string; text: string }>[] = [];
  // Finished requests only: the body of an abandoned prefetch or stream never arrives, and reading it would hang.
  page.on("requestfinished", (req) => {
    bodies.push(
      (async () => {
        const r = await req.response();
        if (!r || !r.url().startsWith(baseURL!) || !/html|json|x-component|text\/plain/.test(r.headers()["content-type"] ?? "")) return { url: req.url(), text: "" };
        return { url: r.url(), text: await r.text() };
      })().catch(() => ({ url: req.url(), text: "" })),
    );
  });
  const pages: [string, string][] = [
    [S, "Settings"],
    [`${S}/integrations`, "Plugin marketplace"],
    [`${S}/google`, "Google"],
    [`${S}/google-merchant`, "Google Merchant Center"],
    [`${S}/google-reviews`, "Google Reviews"],
    [`${S}/google-analytics`, "Google Analytics"],
    [`${S}/meta-pixel`, "Meta Pixel"],
    [`${S}/clover`, "Clover"],
    [`${S}/payments`, "Payment"],
    [`${S}/payments/stripe`, "Payment"],
    [`${S}/payments/etransfer`, "Payment"],
    [`${S}/payments/add`, "Payment"],
    [`${S}/payments/checkout-rules`, "Payment"],
    [`${S}/email-tracking`, "Email tracking"],
    [`${S}/email-tracking/tracked`, "Email tracking"],
    [`${S}/email-tracking/advanced`, "Email tracking"],
  ];
  for (const [path, heading] of pages) await open(page, path, heading);
  // Client-side navigation too: it fetches the data without a document.
  await open(page, `${S}/payments`, "Payment");
  await page.getByRole("link", { name: /Stripe/ }).first().click();
  await expect(page.getByText("acct_e2e").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 3_000 }).catch(() => {});

  console.log(`checking ${bodies.length} responses`);
  const seen = await Promise.all(bodies);
  // The capture works: values these pages do show are in what was collected.
  expect(seen.some((b) => b.text.includes("e2e-project-1"))).toBe(true);
  expect(seen.some((b) => b.text.includes("E2ECLOVER"))).toBe(true);
  // The TanStack loader answers of a client navigation are read too, not only the documents.
  if (testInfo.project.name.endsWith("-start")) expect(seen.some((b) => b.url.includes("_serverFn") && b.text.includes("acct_e2e"))).toBe(true);
  const secrets = [...Object.entries(planted), ...stored.map((ct, i) => [`sealed${i}`, ct] as const)];
  const leaks = secrets.flatMap(([name, value]) => seen.filter((b) => b.text.includes(value)).map((b) => `${name} in ${b.url}`));
  expect(leaks).toEqual([]);
});

test("payments: the e-Transfer payee is saved", async ({ page }) => {
  await open(page, `${S}/payments/etransfer`, "Payment");
  const payee = page.getByPlaceholder("pay@yourbrand.ca");
  const before = await payee.inputValue();
  const next = `e2e-${Date.now()}@example.com`;
  const save = async (value: string) => {
    await payee.fill(value);
    const [answer] = await Promise.all([page.waitForResponse(posted, { timeout: 30_000 }), page.getByRole("button", { name: /^Save / }).click()]);
    expect(answer.ok()).toBe(true);
  };
  await save(next);
  await open(page, `${S}/payments/etransfer`, "Payment");
  await expect(payee).toHaveValue(next);
  await save(before);
});

test("payments: an unknown method is not found, tax by province saves, add lists the providers", async ({ page }) => {
  await page.goto(`${S}/payments/nope`);
  await expect(page.getByText(notFoundText).first()).toBeVisible({ timeout: 30_000 });
  await open(page, `${S}/payments/checkout-rules`, "Payment");
  await page.getByRole("button", { name: "Edit Ontario" }).filter({ visible: true }).first().click();
  // Saved unchanged: a changed rate would move the prices other specs expect.
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Ontario tax saved").first()).toBeVisible({ timeout: 30_000 });
  await open(page, `${S}/payments/add`, "Payment");
  await expect(page.getByRole("heading", { name: "Add a payment method" })).toBeVisible();
});

test("email tracking and clover: the tabs lead to each section", async ({ page }) => {
  await open(page, `${S}/email-tracking`, "Email tracking");
  await expect(page.getByText("How email tracking works").first()).toBeVisible();
  await page.getByRole("tab", { name: "Tracked emails" }).click();
  await expect(page).toHaveURL(/email-tracking\/tracked$/, { timeout: 30_000 });
  await expect(page.getByText(/Turn on the emails that should also record/).first()).toBeVisible();
  await page.getByRole("tab", { name: "Advanced" }).click();
  await expect(page).toHaveURL(/email-tracking\/advanced$/, { timeout: 30_000 });
  await open(page, `${S}/clover`, "Clover");
  await expect(page.getByText("E2ECLOVER").first()).toBeVisible({ timeout: 30_000 });
});

test("the stored config is put back", async ({ page }) => {
  await writeConfig(original);
  // The Worker caches settings; any settings save empties that cache, so later specs do not see the planted plugins.
  await open(page, `${S}/payments/etransfer`, "Payment");
  const [answer] = await Promise.all([page.waitForResponse(posted, { timeout: 30_000 }), page.getByRole("button", { name: /^Save / }).click()]);
  expect(answer.ok()).toBe(true);
});
