import path from "node:path";
import { expect, test, type APIRequestContext, type APIResponse, type PlaywrightWorkerArgs } from "@playwright/test";
import * as XLSX from "xlsx";
import { apiSignIn, customerCreds, type Creds } from "../helpers/auth";
import { NEXT_URL, START_URL } from "../helpers/parity";
import { expectServedByStart } from "../helpers/served-by";
import { plainStaff, throwawayDb } from "../helpers/staff";

// Files out of and into the console, the Merchant addresses and the map proxy. No provider is called: the map
// addresses only get input they refuse, and the style address (which takes none) only a method it refuses.
const auth = (name: string) => path.join(process.cwd(), "e2e/.auth", `${name}.json`);
type Who = "stranger" | "customer" | "admin" | Creds;
type Playwright = PlaywrightWorkerArgs["playwright"];
type Options = Parameters<APIRequestContext["fetch"]>[1];

/** The same request from the same caller to both builds. */
async function both<T>(playwright: Playwright, who: Who, url: string, options: Options, read: (res: APIResponse) => Promise<T>) {
  const out: T[] = [];
  for (const baseURL of [NEXT_URL, START_URL]) {
    const state = who === "admin" || who === "customer" ? auth(who) : { cookies: [], origins: [] };
    const ip = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.11`;
    const ctx = await playwright.request.newContext({ baseURL, storageState: state, extraHTTPHeaders: { origin: baseURL, "cf-connecting-ip": ip } });
    if (typeof who === "object") await apiSignIn(ctx, who);
    const res = await ctx.fetch(url, { maxRedirects: 0, ...options });
    if (baseURL === START_URL) expectServedByStart(res as never);
    out.push(await read(res));
    await ctx.dispose();
  }
  return out as [T, T];
}

const status = async (res: APIResponse) => res.status();

async function customerPublicId() {
  const sql = throwawayDb();
  const [row] = await sql`select public_id from users where email = ${customerCreds().email}`.finally(() => sql.end());
  return row!.public_id as string;
}

async function exportPaths() {
  return ["/api/customers/export", `/api/customers/${await customerPublicId()}/payments/export`, "/api/inquiries/export", "/api/renewals/export", "/api/wallet/give/export"];
}

async function headerRow(res: APIResponse) {
  const type = res.headers()["content-type"]!;
  const body = await res.body();
  const first = /sheet/.test(type)
    ? JSON.stringify(XLSX.utils.sheet_to_json(Object.values(XLSX.read(body, { type: "buffer" }).Sheets)[0]!, { header: 1 })[0])
    : body.toString("utf8").split("\n")[0]!;
  return { status: res.status(), type, file: res.headers()["content-disposition"], first };
}

test("every export hands the admin the same columns on both builds", async ({ playwright }) => {
  for (const url of await exportPaths()) {
    const [next, start] = await both(playwright, "admin", url, {}, headerRow);
    expect(next.status, url).toBe(200);
    expect(next.first.length, url).toBeGreaterThan(5);
    expect(start, url).toEqual(next);
  }
});

test("exports and the Merchant addresses are refused to a stranger and a customer", async ({ playwright }) => {
  for (const url of [...(await exportPaths()), "/api/google-merchant/images", "/api/google-merchant/sync"]) {
    for (const who of ["stranger", "customer"] as const) {
      const [next, start] = await both(playwright, who, url, {}, status);
      expect([401, 403], `${who} ${url}`).toContain(next);
      expect(start, `${who} ${url}`).toBe(next);
    }
  }
});

test("staff without the permission get no coin history and no Merchant settings", async ({ playwright }) => {
  const staff = await plainStaff();
  for (const url of ["/api/wallet/give/export", "/api/google-merchant/images"]) {
    expect(await both(playwright, staff, url, {}, status), url).toEqual([403, 403]);
  }
});

async function inquiries() {
  const sql = throwawayDb();
  const [row] = await sql`select count(*)::int as n from inquiries`.finally(() => sql.end());
  return row!.n as number;
}

test("an import of a file without the named worksheet is refused alike and writes nothing", async ({ playwright }) => {
  const before = await inquiries();
  const multipart = { file: { name: "leads.csv", mimeType: "text/csv", buffer: Buffer.from("not,a,lead\n1,2,3\n") }, sheet: "Missing", mapping: JSON.stringify({ date: "Date", phone: "Phone" }) };
  const answer = async (res: APIResponse) => ({ status: res.status(), body: await res.text() });
  const [next, start] = await both(playwright, "admin", "/api/inquiries/import", { method: "POST", multipart }, answer);
  expect(next.status).toBe(400);
  expect(start).toEqual(next);
  expect(await inquiries()).toBe(before);
});

test("the map proxy and the image save refuse bad input alike", async ({ playwright }) => {
  const refused: [string, Options, number][] = [
    ["/api/map/tiles/99/0/0", {}, 400],
    ["/api/map/glyphs/Noto/nope.pbf", {}, 400],
    ["/api/map/sprites/other.json", {}, 404],
    ["/api/map/style", { method: "POST" }, 405],
    ["/api/google-merchant/images", { method: "POST", data: {} }, 400],
  ];
  for (const [url, options, expected] of refused) {
    expect(await both(playwright, "admin", url, options, status), url).toEqual([expected, expected]);
  }
});
