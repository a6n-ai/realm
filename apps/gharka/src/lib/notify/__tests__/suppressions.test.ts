import { describe, expect, test, vi } from "vitest";
import { BLOCK_PAGE, createSuppressionService, type SuppressionClient } from "../suppressions";

const summary = { total: { unsubscribe: 3, bounce: 1, complaint: 0, manual: 0 }, last30: {}, thisMonth: {} } as never;

function fake(over: Partial<SuppressionClient> = {}) {
  return {
    listSuppressions: vi.fn(async () => ({ rows: [], total: 0 })),
    suppressionSummary: vi.fn(async () => summary),
    removeSuppression: vi.fn(async () => ({ removed: true as const })),
    suppress: vi.fn(async () => ({ created: true })),
    importSuppressions: vi.fn(async () => ({ accepted: 1, rejected: [] as number[] })),
    ...over,
  } satisfies SuppressionClient;
}

describe("suppression service", () => {
  test("a page asks Relay for one page of the search and reason, newest first", async () => {
    const client = fake({ listSuppressions: vi.fn(async () => ({ rows: [], total: 3 * BLOCK_PAGE })) });
    await createSuppressionService(client).list({ q: "  asha@x.io ", reason: "bounce", page: 3 });
    expect(client.listSuppressions).toHaveBeenCalledWith({
      search: "asha@x.io",
      reasons: ["bounce"],
      sort: "time",
      dir: "desc",
      offset: 2 * BLOCK_PAGE,
      limit: BLOCK_PAGE,
    });
  });

  test("an unknown reason is no filter, and the total gives the page count", async () => {
    const client = fake({ listSuppressions: vi.fn(async () => ({ rows: [], total: 99 })) });
    const page = await createSuppressionService(client).list({ reason: "nonsense", page: 1 });
    expect(client.listSuppressions).toHaveBeenCalledWith(expect.not.objectContaining({ reasons: expect.anything() }));
    expect(page).toMatchObject({ page: 1, pages: 4, total: 99, summary });
  });

  test("a page past the end asks again for the last one", async () => {
    const client = fake({ listSuppressions: vi.fn(async () => ({ rows: [], total: BLOCK_PAGE + 1 })) });
    expect(await createSuppressionService(client).list({ page: 9 })).toMatchObject({ page: 2, pages: 2 });
    expect(client.listSuppressions).toHaveBeenLastCalledWith(expect.objectContaining({ offset: BLOCK_PAGE }));
  });

  test("only a bounce or a manual block can be lifted by staff", async () => {
    const client = fake();
    const svc = createSuppressionService(client);
    expect(await svc.remove("a@x.io", "unsubscribe")).toMatchObject({ ok: false });
    expect(await svc.remove("a@x.io", "complaint")).toMatchObject({ ok: false });
    expect(client.removeSuppression).not.toHaveBeenCalled();
    expect(await svc.remove("a@x.io", "bounce")).toEqual({ ok: true });
    expect(client.removeSuppression).toHaveBeenCalledWith({ email: "a@x.io", reason: "bounce" });
  });

  test("a refusal from Relay comes back as words, not an exception", async () => {
    const client = fake({ removeSuppression: vi.fn(async () => Promise.reject(new Error("rate limited"))) });
    expect(await createSuppressionService(client).remove("a@x.io", "manual")).toMatchObject({ ok: false, message: expect.stringContaining("Too many") });
  });

  test("adding a block lowercases the address and blocks marketing only", async () => {
    const client = fake();
    expect(await createSuppressionService(client).add("  Asha@X.io ")).toEqual({ ok: true });
    expect(client.importSuppressions).toHaveBeenCalledWith([expect.objectContaining({ email: "asha@x.io", reason: "manual", stream: "marketing", source: "admin" })]);
  });
});
