// @vitest-environment jsdom
import { isNotFound, isRedirect } from "@tanstack/react-router";
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const history = { push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn() };
const invalidate = vi.fn();
vi.mock("@tanstack/react-router", async (orig) => ({
  ...(await orig<typeof import("@tanstack/react-router")>()),
  useRouter: () => ({ history, invalidate }),
  useRouterState: ({ select }: { select: (s: unknown) => unknown }) => select({ location: { pathname: "/dashboard/x", searchStr: "?month=2026-12&a=1" } }),
  useParams: () => ({ id: "7" }),
}));

const nav = await import("../next-navigation");
const caught = (fn: () => void): unknown => {
  try {
    fn();
  } catch (e) {
    return e;
  }
  return undefined;
};

afterEach(() => vi.clearAllMocks());

describe("next/navigation shim: control flow", () => {
  it("redirect throws a TanStack redirect to the url", () => {
    const e = caught(() => nav.redirect("/login?callbackUrl=%2Fx")) as { options: { href: string } };
    expect(isRedirect(e)).toBe(true);
    expect(e.options.href).toBe("/login?callbackUrl=%2Fx");
  });
  it("permanentRedirect throws a 308 redirect", () => {
    const e = caught(() => nav.permanentRedirect("/new")) as { options: { statusCode?: number } };
    expect(isRedirect(e)).toBe(true);
    expect(e.options.statusCode).toBe(308);
  });
  it("notFound throws a TanStack not-found", () => {
    expect(isNotFound(caught(() => nav.notFound()))).toBe(true);
  });
  it("forbidden ends the request with a 403", () => {
    const e = caught(() => nav.forbidden());
    expect(e).toBeInstanceOf(Response);
    expect((e as Response).status).toBe(403);
  });
  it("unstable_rethrow passes control-flow errors on and ignores the rest", () => {
    const redirected = caught(() => nav.redirect("/x"));
    expect(() => nav.unstable_rethrow(redirected)).toThrow();
    expect(() => nav.unstable_rethrow(new Error("boom"))).not.toThrow();
  });
});

describe("next/navigation shim: hooks", () => {
  it("useRouter maps push, replace, back and refresh onto the router", () => {
    const { result } = renderHook(() => nav.useRouter());
    result.current.push("/a");
    result.current.replace("/b");
    result.current.back();
    result.current.refresh();
    expect(history.push).toHaveBeenCalledWith("/a");
    expect(history.replace).toHaveBeenCalledWith("/b");
    expect(history.back).toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalled();
  });
  it("usePathname, useSearchParams and useParams read the router state", () => {
    expect(renderHook(() => nav.usePathname()).result.current).toBe("/dashboard/x");
    expect(renderHook(() => nav.useSearchParams()).result.current.get("month")).toBe("2026-12");
    expect(renderHook(() => nav.useParams()).result.current).toEqual({ id: "7" });
  });
});
