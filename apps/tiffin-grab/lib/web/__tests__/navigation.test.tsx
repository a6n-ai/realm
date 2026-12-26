// @vitest-environment jsdom
import { isNotFound, isRedirect } from "@tanstack/react-router";
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const history = { push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn() };
const invalidate = vi.fn();
const navigate = vi.fn();
vi.mock("@tanstack/react-router", async (orig) => ({
  ...(await orig<typeof import("@tanstack/react-router")>()),
  useRouter: () => ({ history, invalidate, navigate }),
  useRouterState: ({ select }: { select: (s: unknown) => unknown }) => select({ location: { pathname: "/dashboard/x", searchStr: "?month=2026-12&a=1" } }),
  useParams: () => ({ id: "7" }),
}));

const setResponseStatus = vi.fn();
vi.mock("@tanstack/react-start/server", () => ({ setResponseStatus }));

const nav = await import("../navigation");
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
  it("forbidden sets the response status to 403 and throws an error the root route renders as no access", () => {
    const e = caught(() => nav.forbidden());
    expect(setResponseStatus).toHaveBeenCalledWith(403);
    expect(nav.isForbiddenError(e)).toBe(true);
    expect(nav.isForbiddenError(new Error("boom"))).toBe(false);
    // A serialized error from a server function arrives as a plain object with the message.
    expect(nav.isForbiddenError({ message: (e as Error).message })).toBe(true);
  });
  it("redirect to a path the Next app serves reloads the document; a ported path navigates on the client", () => {
    expect((caught(() => nav.redirect("/dashboard/not-ported?callbackUrl=%2Fx")) as { options: { reloadDocument?: boolean } }).options.reloadDocument).toBe(true);
    expect((caught(() => nav.redirect("/dashboard/notifications/analytics")) as { options: { reloadDocument?: boolean } }).options.reloadDocument).toBeFalsy();
  });
  it("unstable_rethrow passes control-flow errors on and ignores the rest", () => {
    const redirected = caught(() => nav.redirect("/x"));
    expect(() => nav.unstable_rethrow(redirected)).toThrow();
    expect(() => nav.unstable_rethrow(new Error("boom"))).not.toThrow();
  });
});

describe("next/navigation shim: hooks", () => {
  beforeEach(() => window.history.replaceState({}, "", "/dashboard/x"));

  it("loads a page the apex redirects to app. in full", () => {
    window.history.replaceState({}, "", "/faq");
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, href: "https://tiffingrab.ca/faq", hostname: "tiffingrab.ca", pathname: "/faq", assign, replace: vi.fn() });
    const splash = vi.fn();
    window.addEventListener("tg:splash", splash);
    renderHook(() => nav.useRouter()).result.current.push("/dashboard/notifications/analytics");
    expect(splash).toHaveBeenCalledTimes(1);
    window.removeEventListener("tg:splash", splash);
    expect(assign).toHaveBeenCalledWith("/dashboard/notifications/analytics");
    expect(history.push).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("useRouter maps push, replace, back and refresh onto the router", () => {
    const { result } = renderHook(() => nav.useRouter());
    result.current.push("/dashboard/notifications/analytics?a=1");
    result.current.replace("/dashboard/notifications/analytics");
    result.current.back();
    result.current.refresh();
    expect(history.push).toHaveBeenCalledWith("/dashboard/notifications/analytics?a=1");
    expect(history.replace).toHaveBeenCalledWith("/dashboard/notifications/analytics");
    expect(history.back).toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalled();
  });
  it("useRouter push and replace do a full page load for a path the Next app serves", () => {
    const assign = vi.fn();
    const replace = vi.fn();
    Object.defineProperty(window, "location", { value: { href: "http://localhost/me", hostname: "localhost", assign, replace }, writable: true, configurable: true });
    const { result } = renderHook(() => nav.useRouter());
    result.current.push("/dashboard/not-ported");
    result.current.replace("/me/not-ported");
    expect(assign).toHaveBeenCalledWith("/dashboard/not-ported");
    expect(replace).toHaveBeenCalledWith("/me/not-ported");
    expect(history.push).not.toHaveBeenCalled();
    expect(history.replace).not.toHaveBeenCalled();
  });
  it("useRouter treats a bare query as the page we are on: a client navigation, not a reload", () => {
    const replace = vi.fn();
    Object.defineProperty(window, "location", { value: { hostname: "localhost", pathname: "/dashboard/dispatch", assign: vi.fn(), replace }, writable: true, configurable: true });
    const { result } = renderHook(() => nav.useRouter());
    result.current.replace("?view=done");
    result.current.push("?view=cleanup");
    expect(history.replace).toHaveBeenCalledWith("/dashboard/dispatch?view=done");
    expect(history.push).toHaveBeenCalledWith("/dashboard/dispatch?view=cleanup");
    expect(replace).not.toHaveBeenCalled();
  });
  it("useRouter keeps the scroll position when told scroll: false, as Next does", () => {
    Object.defineProperty(window, "location", { value: { hostname: "localhost", pathname: "/dashboard/dispatch", assign: vi.fn(), replace: vi.fn() }, writable: true, configurable: true });
    const { result } = renderHook(() => nav.useRouter());
    result.current.replace("?view=done", { scroll: false });
    result.current.push("/dashboard/notifications/analytics?a=1#top", { scroll: false });
    expect(navigate).toHaveBeenNthCalledWith(1, { to: "/dashboard/dispatch", search: { view: "done" }, hash: "", replace: true, resetScroll: false });
    expect(navigate).toHaveBeenNthCalledWith(2, { to: "/dashboard/notifications/analytics", search: { a: "1" }, hash: "top", replace: false, resetScroll: false });
    expect(history.push).not.toHaveBeenCalled();
    expect(history.replace).not.toHaveBeenCalled();
  });
  it("usePathname, useSearchParams and useParams read the router state", () => {
    expect(renderHook(() => nav.usePathname()).result.current).toBe("/dashboard/x");
    expect(renderHook(() => nav.useSearchParams()).result.current.get("month")).toBe("2026-12");
    expect(renderHook(() => nav.useParams()).result.current).toEqual({ id: "7" });
  });
});
