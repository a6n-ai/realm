import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import {
  inquiriesFrame,
  inquiriesPageData,
  inquiryImportSources,
  inquiryStats,
  type InquiriesListActor,
  type InquiriesListSettings,
} from "../inquiries-list.page-data.d1";

let h: Awaited<ReturnType<typeof openD1>>;
let orgA: string;
let orgB: string;
let staffA: string;

const settings: InquiriesListSettings = {
  minTiffinsPerWeek: 2,
  maxTiffinsPerWeek: 14,
  timezone: "America/Toronto",
  maxDiscountPct: 25,
  cutoffHour: 12,
  standingCutoffHour: 18,
  weeklyCutoffs: undefined,
  defaultCountry: "CA",
};

beforeAll(async () => {
  h = await openD1();
  const [oa, ob] = await h.db.insert(s.organization).values([{ name: "Org A", clientCode: "OA" }, { name: "Org B", clientCode: "OB" }] as never).returning();
  orgA = oa!.id;
  orgB = ob!.id;
  const [st] = await h.db.insert(s.users).values({ email: "lead@a.com", role: "admin", name: "Lead Staff", bauthCreatedAt: new Date(), bauthUpdatedAt: new Date() } as never).returning();
  staffA = st!.id;
  await h.db.insert(s.member).values({ organizationId: orgA, userId: staffA, role: "admin", createdAt: new Date() } as never);
  const [src] = await h.db.insert(s.leadSources).values({ key: "instagram", label: "Instagram" } as never).returning();
  await h.db.insert(s.deliveryZones).values([
    { name: "OrgA Zone", postalPrefixes: ["M5"], slotWindow: "5-7", active: true, organizationId: orgA },
    { name: "OrgB Secret", postalPrefixes: ["K1"], slotWindow: "5-7", active: true, organizationId: orgB },
  ] as never);
  const now = Date.now();
  await h.db.insert(s.inquiries).values([
    { fullName: "Lead One", phone: "+16475551001", sourceId: src!.id, currentOwner: staffA, organizationId: orgA, createdAt: now },
    { fullName: "Lead Two", phone: "+16475551002", sourceId: src!.id, currentOwner: staffA, organizationId: orgB, createdAt: now },
  ] as never);
});

afterAll(async () => {
  await h.close();
});

describe("inquiries-list.page-data.d1", () => {
  it("gates frame view on canRenewals and loads stats, queues and sheet data scoped by visible", async () => {
    expect(inquiriesFrame({ view: "renewals" }, false)).toEqual({ canRenewals: false, view: "leads" });
    expect(inquiriesFrame({ view: "renewals" }, true)).toEqual({ canRenewals: true, view: "renewals" });

    const actor: InquiriesListActor = {
      viewerId: staffA,
      visible: [orgA],
      ownClient: orgA,
      canRenewals: true,
      canExport: true,
      canReassign: true,
      wallet: false,
      finance: false,
    };
    const data = await inquiriesPageData(h.db, actor, {}, settings, Date.now());
    expect(data.view).toBe("leads");
    expect(data.stats.find((k) => k.key === "total")?.value).toBe(1);
    expect(data.add.sheet.zones.map((z) => z.name)).toEqual(["OrgA Zone"]);
    expect(data.leads?.rows.map((r) => r.fullName)).toEqual(["Lead One"]);
    expect(data.renewals).toBeNull();
    expect(await inquiryImportSources(h.db)).toEqual([{ key: "instagram", label: "Instagram" }]);
  });

  it("fails closed to zero counts when visible orgs is empty", async () => {
    const emptyStats = await inquiryStats(h.db, [], staffA, {}, settings.timezone, Date.now());
    expect(emptyStats.find((k) => k.key === "total")?.value).toBe(0);
  });
});
