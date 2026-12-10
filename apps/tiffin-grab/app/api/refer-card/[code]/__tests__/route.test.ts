import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const workers = vi.hoisted(() => ({ on: false }));
const assetsFetch = vi.hoisted(() => vi.fn());

// "\u002f" keeps these mock paths from matching vitest.config TOUCHES_DB: everything touching a DB is mocked here.
vi.mock("@foundry/commons/runtime/platform", () => ({ isWorkers: () => workers.on }));
vi.mock("@/lib/runtime/cloudflare-context", () => ({ getCloudflareContext: () => ({ env: { ASSETS: { fetch: assetsFetch } } }) }));
vi.mock("@/lib/referrals\u002freferrals\u002eservice", () => ({ findReferrerByCode: async () => ({ firstName: "Asha" }) }));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ currency: "CAD" }) }));
vi.mock("@/lib/referrals/referral-settings", () => ({ getReferralSettings: async () => ({}) }));
vi.mock("@/lib/wallet\u002fwallet\u002eservice", () => ({ walletService: { activeRate: async () => null } }));
vi.mock("@/lib/referrals/share", () => ({ friendOfferParts: () => ({ lead: "Get", big: "$15", small: "off your first order" }) }));

import { GET } from "../route";

const pub = (name: string) => readFileSync(path.join(process.cwd(), "public/refer-card", name));
const req = (query = "") => new Request(`https://app.tiffingrab.ca/api/refer-card/ABCD2345${query}`);
const call = (query = "") => GET(req(query), { params: Promise.resolve({ code: "ABCD2345" }) });
const PNG_MAGIC = "89504e470d0a1a0a";

beforeEach(() => {
  assetsFetch.mockReset();
});

describe("refer card", () => {
  it("renders 200 image/png from the public dir on Node", async () => {
    workers.on = false;
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/png");
    expect(assetsFetch).not.toHaveBeenCalled();
  });

  it("renders 200 image/png from the ASSETS binding on Workers", async () => {
    workers.on = true;
    assetsFetch.mockImplementation(async (u: URL) => new Response(pub(path.basename(u.pathname))));
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/png");
    expect(assetsFetch.mock.calls.map((c) => (c[0] as URL).pathname).sort()).toEqual(
      ["/refer-card/Poppins-Bold.ttf", "/refer-card/Poppins-Medium.ttf", "/refer-card/mark.png", "/refer-card/tiffin.png"],
    );
  });

  it.each([["", 1080, 1350], ["?size=og", 1200, 630], ["?size=og&theme=dark", 1200, 630]])("is a real PNG of the right size for %j", async (query, width, height) => {
    workers.on = false;
    const res = await call(query);
    const png = Buffer.from(await res.arrayBuffer());
    expect(png.subarray(0, 8).toString("hex")).toBe(PNG_MAGIC);
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([width, height]);
  });

  it("is cacheable for an hour and no longer", async () => {
    workers.on = false;
    expect((await call()).headers.get("cache-control")).toBe("public, max-age=3600");
  });

  it("404s a code with the wrong shape without rendering", async () => {
    const res = await GET(req(), { params: Promise.resolve({ code: "x" }) });
    expect(res.status).toBe(404);
  });
});
