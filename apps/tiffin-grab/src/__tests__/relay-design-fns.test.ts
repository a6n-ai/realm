import { beforeEach, describe, expect, it, vi } from "vitest";

// A server function here is its validator and handler, run in place.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let check = (raw: unknown) => raw;
    const fn = {
      validator: (v: typeof check) => ((check = v), fn),
      handler: (run: (a: { data: unknown }) => unknown) => async (a: { data: unknown }) => run({ data: check(a.data) }),
    };
    return fn;
  },
}));
const guard = vi.fn(async (_: unknown) => {});
const staffSession = vi.fn(async () => ({ user: { email: "staff@tiffingrab.ca" as string | null } }));
vi.mock("../lib/guarded", () => ({ guard: (p: unknown) => guard(p), staffSession: () => staffSession() }));
vi.mock("@/lib/runtime/cf-env", () => ({ cfEnv: () => ({}) }));
const mode = vi.fn(() => ({ brand: "tiffin", onRelay: true }));
vi.mock("@/lib/relay/embed-mode", () => ({ campaignsMode: () => mode() }));

import type { RelayClient } from "@/lib/relay/client";
import { setRelayClientForTests } from "@/lib/relay/client";
import { emptyDesign } from "@/lib/relay/empty-design";
import { openRelayTemplate, reviewRelayDesign, saveRelayDesign, testRelayCampaign, undoRelayDesign, uploadRelayImage } from "../lib/relay-design.fns";

const value = emptyDesign.value;
const relay = {
  saveCampaignDraft: vi.fn(async () => ({ rev: 3 })),
  undoCampaignConversion: vi.fn(async () => ({ rev: 4, value })),
  getCampaign: vi.fn(async () => ({ html: "<p>Hi</p>" })),
  checkCampaign: vi.fn(async () => ({ checks: [{ id: "a", text: "Empty", blocking: true, target: { line: 1 } }], inbox: null })),
  testCampaign: vi.fn(async () => ({ status: "queued" })),
  templateEmail: vi.fn(async () => value),
  uploadImage: vi.fn(async () => ({ url: "https://relay.test/i/a.png" })),
};

const image = (bytes: number) => {
  const data = new FormData();
  data.set("file", new File([new Uint8Array(bytes)], "a.png"));
  data.set("site", "tiffingrab");
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  setRelayClientForTests(relay as unknown as RelayClient);
});

describe("the email editor's server functions", () => {
  it("pass the edit to Relay with the copy it started from", async () => {
    expect(await saveRelayDesign({ data: { id: "c1", rev: 2, value, keep: "conversion" } })).toEqual({ ok: true, rev: 3 });
    expect(relay.saveCampaignDraft).toHaveBeenCalledWith("c1", { rev: 2, value, keep: "conversion" });
    expect(await undoRelayDesign({ data: { id: "c1", rev: 3 } })).toEqual({ ok: true, rev: 4, value });
    await expect(saveRelayDesign({ data: { id: "c1", rev: 2, value: { subject: 1 } } } as never)).rejects.toThrow();
  });

  it("show the saved email with its problems", async () => {
    expect(await reviewRelayDesign({ data: { id: "c1" } })).toEqual({ ok: true, html: "<p>Hi</p>", checks: [{ id: "a", text: "Empty", blocking: true }] });
    expect(await openRelayTemplate({ data: { id: "t1" } })).toEqual({ ok: true, value });
  });

  it("send a test only to the signed-in person, whatever the browser asks for", async () => {
    expect(await testRelayCampaign({ data: { id: "c1", to: "someone@else.test" } } as never)).toEqual({ ok: true });
    expect(relay.testCampaign).toHaveBeenCalledWith("c1", "staff@tiffingrab.ca");
    relay.testCampaign.mockResolvedValueOnce({ status: "suppressed" });
    expect(await testRelayCampaign({ data: { id: "c1" } })).toMatchObject({ ok: false });
    staffSession.mockResolvedValueOnce({ user: { email: null } });
    expect(await testRelayCampaign({ data: { id: "c1" } })).toMatchObject({ ok: false, message: "Add an email address to your account first." });
  });

  it("refuse a large image before it reaches Relay", async () => {
    expect(await uploadRelayImage({ data: image(10) })).toEqual({ ok: true, url: "https://relay.test/i/a.png" });
    expect(await uploadRelayImage({ data: image(5 * 1024 * 1024 + 1) })).toEqual({ ok: false, message: "This image is over 5 MB. Choose a smaller one." });
    expect(relay.uploadImage).toHaveBeenCalledTimes(1);
  });

  it("say why Relay refused", async () => {
    relay.saveCampaignDraft.mockRejectedValueOnce(new Error("campaign changed"));
    expect(await saveRelayDesign({ data: { id: "c1", rev: 1, value } })).toEqual({ ok: false, message: "Someone else changed this campaign. Reload it to see their version." });
  });

  it("do nothing without the permission, or for a brand that is not on Relay", async () => {
    guard.mockRejectedValue(new Error("no access"));
    const calls = () => [
      saveRelayDesign({ data: { id: "c1", rev: 1, value } }),
      undoRelayDesign({ data: { id: "c1", rev: 1 } }),
      reviewRelayDesign({ data: { id: "c1" } }),
      testRelayCampaign({ data: { id: "c1" } }),
      openRelayTemplate({ data: { id: "t1" } }),
      uploadRelayImage({ data: image(10) }),
    ];
    for (const r of await Promise.allSettled(calls())) expect(r).toMatchObject({ status: "rejected", reason: { message: "no access" } });
    guard.mockResolvedValue(undefined);
    mode.mockReturnValue({ brand: "tiffin", onRelay: false });
    for (const r of await Promise.all(calls())) expect(r).toMatchObject({ ok: false });
    mode.mockReturnValue({ brand: "tiffin", onRelay: true });
    for (const f of Object.values(relay)) expect(f).not.toHaveBeenCalled();
  });
});
