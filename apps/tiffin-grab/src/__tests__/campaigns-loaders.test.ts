import { beforeEach, describe, expect, it, vi } from "vitest";

// A server function is its handler here: what it returns is what reaches the browser.
vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain };
});
const guard = vi.fn();
vi.mock("../lib/guarded", () => ({ guard }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ timezone: "America/Toronto" }) }));
vi.mock("@/lib/list/default-month", () => ({ withDefaultMonth: async (sp: object) => sp, withListDates: async (sp: object) => sp }));
vi.mock("@/lib/runtime/env", () => ({ awsRegion: () => "us-east-1", processEnv: () => ({}) }));
const getSesSendQuota = vi.fn();
vi.mock("@relay/email", () => ({ getSesSendQuota }));
vi.mock("@relay/engine", () => ({
  buildUnsubscribeUrl: () => "https://x.test.invalid/u?t=signed",
  campaignBrandColumn: () => ({}),
  campaignFromLine: () => "TiffinGrab <a@test.invalid>",
  withPreviewFooter: (content: { channel: string }[]) => content.map((c) => ({ ...c, previewed: true })),
  listContactListMembers: async () => [{ publicId: "clm_1", name: "N", email: null, phone: "1", unsubscribedAt: null }],
}));
vi.mock("@/lib/notifications/deps", () => ({ campaignDeps: {} }));
vi.mock("@/lib/notifications/campaign-config", () => ({
  campaignConfig: async () => ({ unsubscribe: { baseUrl: "b", secret: "secret-canary" }, sender: { name: "S", postalAddress: "A" } }),
}));
vi.mock("@/lib/customer-groups/customer-groups.service", () => ({ syncAllGroupContactLists: async () => [], findCustomerGroup: async () => null }));
const loadNotificationLogs = vi.fn(async () => ({ rows: [], sort: { column: "time", dir: "desc" }, total: 0, page: 0, size: 25 }));
vi.mock("@/lib/notifications/logs-query", () => ({ loadNotificationLogs }));
vi.mock("@/lib/notifications/lists", () => ({
  CAMPAIGN_SORT_COLUMNS: ["name", "status", "createdAt"],
  CONTACT_LIST_SORT_COLUMNS: ["name", "memberCount", "createdAt"],
  listCampaigns: async () => ({ rows: [], total: 0 }),
  listContactListChoices: async () => [],
  contactListStats: async () => ({ lists: 1, contacts: 2 }),
  listContactLists: async () => ({
    rows: [{ publicId: "cl_1", name: "L", consentSource: "purchase", consentAt: 1, consentNote: null, memberCount: 2, segmentDef: { note: "segment-canary" }, createdAt: 1 }],
    total: 1,
  }),
}));

let campaignRow: Record<string, unknown> | undefined;
const asked: string[] = [];
vi.mock("@/db/client", () => ({
  db: {
    $count: async () => 0,
    select: (fields: Record<string, unknown>) => {
      const key = "systemKey" in fields ? "campaign" : "revision" in fields ? "content" : "address" in fields ? "unsubscribes" : "recipients" in fields ? "runs" : "consentNote" in fields ? "list" : "other";
      asked.push(key);
      const rows = key === "campaign" && campaignRow ? [campaignRow] : key === "content" ? [{ channel: "email" }] : key === "list" ? [{ name: "L", consentSource: "purchase", consentAt: 1, consentNote: null, memberCount: 1 }] : [];
      const chain: Record<string, unknown> = { then: (done: (v: unknown) => unknown) => Promise.resolve(rows).then(done) };
      for (const step of ["from", "where", "orderBy", "groupBy", "limit"]) chain[step] = () => chain;
      return chain;
    },
  },
}));

const fns = await import("../lib/campaigns.fns");
type Out = Record<string, never>;
const run = (fn: unknown, data: unknown = {}) => (fn as (args: { data: unknown }) => Promise<Out>)({ data });
const draft = { id: 7n, publicId: "cmp_1", brand: null, name: "C", channels: ["email"], status: "draft", audience: {}, counts: null, sentAt: null, systemKey: null };

beforeEach(() => {
  vi.clearAllMocks();
  asked.length = 0;
  campaignRow = draft;
  getSesSendQuota.mockResolvedValue({ max24HourSend: 10, sentLast24Hours: 1, maxSendRate: 1, productionAccessEnabled: true });
});

describe("campaign and contact list loaders", () => {
  it.each([
    ["loadCampaigns", {}],
    ["loadSesQuota", undefined],
    ["loadCampaign", { id: "cmp_1", query: {} }],
    ["loadContactLists", {}],
    ["loadContactList", "cl_1"],
    ["loadContactListImport", undefined],
  ] as const)("%s needs notification:read", async (name, data) => {
    await run(fns[name], data);
    expect(guard).toHaveBeenCalledWith({ notification: ["read"] });
  });

  it("answers not found for a campaign that does not exist", async () => {
    campaignRow = undefined;
    await expect(run(fns.loadCampaign, { id: "cmp_nope", query: {} })).rejects.toThrow("NOT_FOUND");
  });

  it("sends a draft without its internal id or the unsubscribe secret, and reads no runs or logs", async () => {
    // Throws on a bigint, as the wire would.
    const wire = JSON.stringify(await run(fns.loadCampaign, { id: "cmp_1", query: {} }));
    expect(wire).toContain("signed");
    expect(wire).not.toContain("secret-canary");
    expect(loadNotificationLogs).not.toHaveBeenCalled();
    expect(asked).not.toContain("runs");
  });

  it("reads a system campaign's runs and logs by its internal id", async () => {
    campaignRow = { ...draft, status: "sent", systemKey: "menu" };
    JSON.stringify(await run(fns.loadCampaign, { id: "cmp_1", query: { q: "a" } }));
    expect(loadNotificationLogs).toHaveBeenCalledWith({ q: "a" }, { campaignId: 7n });
    expect(asked).toContain("runs");
  });

  it("leaves a contact list's saved segment on the server", async () => {
    const wire = JSON.stringify(await run(fns.loadContactLists));
    expect(wire).not.toContain("segment-canary");
    expect(wire).toContain('"isSegment":true');
  });

  it("shows no quota when SES will not say", async () => {
    getSesSendQuota.mockRejectedValue(new Error("no permission"));
    expect(await run(fns.loadSesQuota)).toBeNull();
  });
});
