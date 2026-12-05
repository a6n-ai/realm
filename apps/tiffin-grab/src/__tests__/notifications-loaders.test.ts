import { beforeEach, describe, expect, it, vi } from "vitest";

// A server function is its handler here: what it returns is what reaches the browser.
vi.mock("@tanstack/react-start", () => {
  const chain = { validator: () => chain, handler: (fn: unknown) => fn };
  return { createServerFn: () => chain };
});
const granted = new Set<string>();
vi.mock("@/lib/auth/guards", () => ({ can: async (perm: Record<string, string[]>) => granted.has(Object.entries(perm)[0]!.join(":")) }));
const guard = vi.fn();
vi.mock("../lib/guarded", () => ({ guard }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("@/lib/settings", () => ({ getAppSettings: async () => ({ timezone: "America/Toronto" }) }));
vi.mock("@relay/engine", () => ({ buildUnsubscribeUrl: () => "https://x.test.invalid/u?t=signed" }));
vi.mock("@/lib/notifications/campaign-config", () => ({
  campaignConfig: async () => ({ unsubscribe: { baseUrl: "b", secret: "secret-canary" }, sender: { name: "S", postalAddress: "A" } }),
}));
const ensureMenuReminder = vi.fn();
vi.mock("@/lib/notifications/menu-reminder", () => ({ ensureMenuReminder }));
vi.mock("@/lib/notifications/lists", () => ({ listSystemCampaigns: async () => [{ publicId: "cmp_s", name: "Menu reminder", sentAt: null, counts: null }] }));
const template = { id: 4n, event: "order_confirmed", channel: "email", locale: "en", subject: "Hi", body: null, html: null, text: null, enabled: true, revision: 1, updatedAt: 5 };
vi.mock("@/lib/notifications/notification-template.service", () => ({ listTemplates: async () => [template], sampleMap: () => ({}) }));
vi.mock("@/lib/notifications/activity.page-data", () => ({ notificationActivityPageData: async () => null }));
const page = { rows: [], sort: { column: "time", dir: "desc" }, total: 0, page: 0, size: 25 };
vi.mock("@/lib/notifications/logs-query", () => ({
  loadNotificationLogs: async () => page,
  loadSuppressedAddresses: async () => page,
  suppressionSummary: async () => ({ total: {}, thisMonth: {}, last30: {} }),
}));

const fns = await import("../lib/notifications.fns");
const { HIDDEN_EVENTS } = await import("@/lib/notifications/events");
const { appEvent } = await import("@/db/schema");
template.event = appEvent.enumValues.find((e) => !HIDDEN_EVENTS.includes(e))!;
type Out = Record<string, never>;
const run = (fn: unknown, data: unknown = {}) => (fn as (args: { data: unknown }) => Promise<Out>)({ data });
// Throws on a bigint, as the wire would.
const wire = (value: unknown) => JSON.stringify(value);

beforeEach(() => {
  vi.clearAllMocks();
  granted.clear();
});

describe("notification loaders", () => {
  it.each([
    ["loadTemplates", {}],
    ["loadTemplate", "EVENT"],
    ["loadSendLogs", {}],
    ["loadActivityLog", {}],
    ["loadUnsubscribed", {}],
  ] as const)("%s needs notification:read", async (name, data) => {
    await run(fns[name], data === "EVENT" ? template.event : data);
    expect(guard).toHaveBeenCalledWith({ notification: ["read"] });
  });

  it("seeds and lists the bulk templates only for someone who may edit notifications", async () => {
    expect(wire(await run(fns.loadTemplates))).not.toContain("cmp_s");
    expect(ensureMenuReminder).not.toHaveBeenCalled();
    granted.add("notification:write");
    expect(wire(await run(fns.loadTemplates))).toContain("cmp_s");
    expect(ensureMenuReminder).toHaveBeenCalled();
  });

  it("sends a template editor without the unsubscribe secret or row ids", async () => {
    const out = wire(await run(fns.loadTemplate, template.event));
    expect(out).toContain("signed");
    expect(out).not.toContain("secret-canary");
  });

  it("answers not found for an event that has no templates", async () => {
    await expect(run(fns.loadTemplate, "nope")).rejects.toThrow("NOT_FOUND");
  });
});
