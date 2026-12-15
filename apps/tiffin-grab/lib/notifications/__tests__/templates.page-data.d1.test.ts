import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import { bulkTemplatesPageData, isTemplateEvent, templateListPageData, templatePageData } from "../templates.page-data.d1";

vi.mock("../campaign-config.d1", () => ({ campaignConfig: async () => ({ unsubscribe: { baseUrl: "https://x.test", secret: "k" }, sender: { name: "TG", postalAddress: "1 Main St" } }) }));

let h: Awaited<ReturnType<typeof openD1>>;
beforeAll(async () => { h = await openD1(); });
afterAll(async () => { await h.close(); });

describe("template page data on D1", () => {
  it("lists events, loads one event's editor data, and gates the bulk page on write access", async () => {
    const list = await templateListPageData(h.db, {});
    expect(list.items.length).toBeGreaterThan(0);
    const event = list.items[0]!.event;
    expect(isTemplateEvent(event)).toBe(true);
    expect(isTemplateEvent("not_an_event")).toBe(false);

    const page = await templatePageData(h.db, event);
    expect(page?.event).toBe(event);
    expect(page?.footer?.address).toBe("1 Main St");
    expect(await templatePageData(h.db, "not_an_event")).toBeNull();

    expect(await bulkTemplatesPageData(h.db, false)).toBeNull();
    const bulk = await bulkTemplatesPageData(h.db, true);
    expect(bulk?.rows.some((r) => r.name === "Weekly menu reminder")).toBe(true);
  });
});
