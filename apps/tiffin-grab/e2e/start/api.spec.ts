import { readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { expect, test } from "@playwright/test";
import { assertDisposableDb } from "../../db/disposable-db";
import { adminCreds, apiSignIn } from "../helpers/auth";
import { expectServedByStart } from "../helpers/served-by";

// The API routes the ported pages call, answered by the TanStack Worker.
const START = "http://localhost:8788";
const auth = (name: string) => path.join(process.cwd(), `e2e/.auth/${name}.json`);
// This project signs every new context in as the admin unless it is told otherwise.
const nobody = { baseURL: START, storageState: { cookies: [], origins: [] } };
const served = (r: { headers(): Record<string, string> }) => expectServedByStart(r as never);

/** An order that does not belong to the seeded customer. */
async function someoneElsesOrder() {
  const sql = postgres(assertDisposableDb(process.env.DATABASE_URL), { max: 1 });
  const [row] = await sql`select o.public_id as id from orders o join users u on u.id = o.user_id
    where o.organization_id is not null and u.email <> 'customer@tiffingrab.ca' order by o.id limit 1`.finally(() => sql.end());
  expect(row, "the seed has another customer's order").toBeTruthy();
  return row!.id as string;
}

test.describe("API on the TanStack Worker", () => {
  test("signs in, and answers the session only to its owner", async ({ playwright }) => {
    const ctx = await playwright.request.newContext(nobody);
    const before = await ctx.get("/api/auth/get-session");
    served(before);
    expect(await before.json()).toBeNull();
    await apiSignIn(ctx, adminCreds());
    const after = await ctx.get("/api/auth/get-session");
    expect((await after.json()).user.email).toBe(adminCreds().email);
    await ctx.dispose();
  });

  test("serves the captcha key and the analytics script without a session", async ({ playwright }) => {
    const ctx = await playwright.request.newContext(nobody);
    const captcha = await ctx.get("/api/captcha");
    served(captcha);
    expect(await captcha.json()).toHaveProperty("siteKey");
    const analytics = await ctx.get("/api/analytics?site=tiffingrab");
    expect(analytics.headers()["content-type"]).toContain("javascript");
    await ctx.dispose();
  });

  test("keeps receipts and files from strangers", async ({ playwright }) => {
    const order = await someoneElsesOrder();
    const anonymous = await playwright.request.newContext(nobody);
    for (const url of [`/api/receipts/${order}`, "/api/files/payments/nope.png"]) {
      const res = await anonymous.get(url);
      served(res);
      expect([401, 403, 404], url).toContain(res.status());
    }
    const customer = await playwright.request.newContext({ baseURL: START, storageState: auth("customer") });
    expect((await customer.get(`/api/receipts/${order}`)).status()).toBe(404);
    await anonymous.dispose();
    await customer.dispose();
  });

  test("renders a receipt and stores an upload for staff", async ({ playwright }) => {
    const admin = await playwright.request.newContext({ baseURL: START, storageState: auth("admin") });
    const receipt = await admin.get(`/api/receipts/${await someoneElsesOrder()}`);
    served(receipt);
    expect(receipt.status()).toBe(200);
    expect(receipt.headers()["content-type"]).toContain("application/pdf");

    const bytes = readFileSync(path.join(process.cwd(), "e2e/fixtures/payment-proof.png"));
    const upload = await admin.post("/api/files/upload", { headers: { origin: START }, multipart: { file: { name: "e2e.png", mimeType: "image/png", buffer: bytes }, prefix: "e2e" } });
    expect(upload.status(), await upload.text()).toBe(200);
    const stored = (await upload.json()) as { filePath: string };
    const read = await admin.get(`/api/files/${stored.filePath}`);
    expect(read.status()).toBe(200);
    expect(Buffer.compare(await read.body(), bytes)).toBe(0);
    await admin.dispose();
  });
});
