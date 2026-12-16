import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { openD1 } from "@/db/d1/spike/harness";
import { bindDbForTests } from "@/db/d1/client";
import * as s from "@/db/d1/schema";

vi.mock("@/lib/auth/session.d1", () => ({ getSession: async () => null }));
const h = vi.hoisted(() => ({ installed: true, appSecret: "app-secret" as string | null }));
vi.mock("@/lib/services/meta-pixel/config.d1", () => ({
  metaPixel: {
    getConfig: async () => ({ installed: h.installed }),
    leadgenConnection: async () => ({ pageAccessToken: "page-token", appSecret: h.appSecret, verifyToken: "verify" }),
    connection: async () => null,
  },
}));

const { ingestMetaLeadgenWebhook } = await import("./leadgen-ingest.d1");

let db: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => {
  db = await openD1();
  bindDbForTests(db.db);
  const [src] = await db.db.insert(s.leadSources).values({ key: "facebook", label: "Facebook" } as never).returning();
  await db.db.insert(s.leadSubsources).values({ sourceId: src!.id, key: "instant_forms", label: "Instant Forms" } as never);
});
afterAll(async () => { vi.unstubAllGlobals(); bindDbForTests(null); await db.close(); });

const leadId = () => `${Date.now()}${String(Math.floor(Math.random() * 1000)).padStart(3, "0")}`;
const webhook = (id: string) => JSON.stringify({ object: "page", entry: [{ changes: [{ field: "leadgen", value: { leadgen_id: id, created_time: 1_700_000_000 } }] }] });
const sign = (body: string) => `sha256=${createHmac("sha256", "app-secret").update(body).digest("hex")}`;
const stubLead = (id: string, fieldData: { name: string; values: string[] }[]) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id, created_time: "2026-01-01T00:00:00+0000", field_data: fieldData }), { status: 200, headers: { "content-type": "application/json" } })));

describe("Meta leadgen webhook on D1", () => {
  it("refuses an uninstalled plugin, a missing secret and a bad signature, calling Meta never", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const body = webhook(leadId());
    h.installed = false;
    expect(await ingestMetaLeadgenWebhook(body, sign(body))).toMatchObject({ ok: false, status: 503 });
    h.installed = true;
    h.appSecret = null;
    expect(await ingestMetaLeadgenWebhook(body, sign(body))).toMatchObject({ ok: false, status: 503 });
    h.appSecret = "app-secret";
    for (const header of [null, "sha256=00", sign(body + " ")]) expect(await ingestMetaLeadgenWebhook(body, header)).toMatchObject({ ok: false, status: 401 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("files a signed lead as a new Instant Forms inquiry, once", async () => {
    const id = leadId();
    stubLead(id, [{ name: "full_name", values: ["Asha Rao"] }, { name: "phone_number", values: ["6475550142"] }, { name: "city", values: ["Calgary"] }]);
    const body = webhook(id);
    expect(await ingestMetaLeadgenWebhook(body, sign(body))).toEqual({ ok: true, ingested: 1 });
    expect(await ingestMetaLeadgenWebhook(body, sign(body))).toEqual({ ok: true, ingested: 1 });
    const rows = await db.db.select().from(s.inquiries).where(eq(s.inquiries.metaLeadId, id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ fullName: "Asha Rao" });
    expect(rows[0]!.notes).toContain("city: Calgary");
  });
});
