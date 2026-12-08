import { afterEach, describe, expect, it, vi } from "vitest";
import { revalidatePath, revalidateTag } from "../../src/shims/next-cache";
import { trackRevalidation } from "../../src/shims/revalidation";
import { settle, track } from "../action-args";

const g = globalThis as Record<string, unknown>;
afterEach(() => {
  delete g.__tgTrackActions;
  delete g.__tgRouter;
});

describe("a write in a bridged action refreshes the page", () => {
  it("marks the call that revalidated, and only that one", async () => {
    const [wrote, read] = await Promise.all([
      trackRevalidation(async () => {
        await Promise.resolve();
        revalidatePath("/dashboard");
        return "wrote";
      }),
      trackRevalidation(async () => "read"),
    ]);
    expect(wrote).toEqual({ value: "wrote", revalidated: true });
    expect(read).toEqual({ value: "read", revalidated: false });
    expect(() => revalidateTag("x")).not.toThrow();
  });

  it("runs the action through the tracker the server entry installs", async () => {
    g.__tgTrackActions = trackRevalidation;
    await expect(track(async () => (revalidatePath("/x"), 1))).resolves.toEqual({ value: 1, revalidated: true });
    delete g.__tgTrackActions;
    await expect(track(async () => 2)).resolves.toEqual({ value: 2, revalidated: false });
  });

  it("invalidates the router before the caller gets the result, when the action revalidated", async () => {
    const order: string[] = [];
    g.__tgRouter = { invalidate: vi.fn(async () => void order.push("invalidate")) };
    await expect(settle(Promise.resolve({ value: "v", revalidated: true })).then((v) => (order.push("result"), v))).resolves.toBe("v");
    expect(order).toEqual(["invalidate", "result"]);
    await settle(Promise.resolve({ value: "v", revalidated: false }));
    expect((g.__tgRouter as { invalidate: ReturnType<typeof vi.fn> }).invalidate).toHaveBeenCalledOnce();
  });
});

describe("a redirect thrown by a bridged action", () => {
  it("is followed, after the page data is refreshed, as Next does", async () => {
    const { redirect } = await import("@tanstack/react-router");
    const order: string[] = [];
    g.__tgRouter = {
      invalidate: vi.fn(async () => void order.push("invalidate")),
      resolveRedirect: (e: { options: object }) => e,
      navigate: vi.fn(async (o: { to: string }) => void order.push(`navigate ${o.to}`)),
    };
    await settle(Promise.reject(redirect({ to: "/me/support/tkt_1" as never })));
    expect(order).toEqual(["invalidate", "navigate /me/support/tkt_1"]);
  });
  it("leaves other errors to the caller", async () => {
    g.__tgRouter = { invalidate: vi.fn(), resolveRedirect: vi.fn(), navigate: vi.fn() };
    await expect(settle(Promise.reject(new Error("boom")))).rejects.toThrow("boom");
  });
});
