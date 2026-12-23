// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({}),
  useRouterState: ({ select }: { select: (s: unknown) => unknown }) => select({ status: "idle", location: { pathname: "/dashboard" } }),
  Link: ({ to, search, hash, replace, resetScroll, children, ...rest }: { to: string; search?: Record<string, string>; hash?: string; replace?: boolean; resetScroll?: boolean; children?: React.ReactNode }) => (
    <a
      href={`${to}${search && Object.keys(search).length ? `?${new URLSearchParams(search)}` : ""}${hash ? `#${hash}` : ""}`}
      data-client="1"
      data-replace={replace ? "1" : undefined}
      data-keep-scroll={resetScroll === false ? "1" : undefined}
      {...rest}
    >
      {children}
    </a>
  ),
}));

const { default: Link } = await import("../link");

// Without globals Testing Library does not unmount between tests.
afterEach(cleanup);

describe("next/link shim", () => {
  it("navigates on the client to a path this Worker serves", () => {
    const { container } = render(<Link href="/dashboard/notifications/analytics?month=2026-12" replace>go</Link>);
    const a = container.querySelector("a")!;
    expect(a.getAttribute("href")).toBe("/dashboard/notifications/analytics?month=2026-12");
    expect(a.dataset.client).toBe("1");
    expect(a.dataset.replace).toBe("1");
  });
  it("renders a plain anchor for another origin or a mailto, so the click is a full page load", () => {
    const { container } = render(<Link href="https://example.com/orders" prefetch={false} className="x">orders</Link>);
    const a = container.querySelector("a")!;
    expect(a.getAttribute("href")).toBe("https://example.com/orders");
    expect(a.dataset.client).toBeUndefined();
    expect(a.className).toBe("x");
  });
  it("keeps the query string and hash of a routed link when the real router builds the href", async () => {
    vi.doUnmock("@tanstack/react-router");
    vi.resetModules();
    const rr = await import("@tanstack/react-router");
    const { default: RealLink } = await import("../link");
    const { parseSearch, stringifySearch } = await import("@/src/search");
    const root = rr.createRootRoute({ component: () => <RealLink href="/dashboard/notifications/analytics?from=0&to=9#top">go</RealLink> });
    const page = rr.createRoute({ getParentRoute: () => root, path: "/dashboard/notifications/analytics", validateSearch: (s: Record<string, unknown>) => s, component: () => null });
    const router = rr.createRouter({ routeTree: root.addChildren([page]), history: rr.createMemoryHistory({ initialEntries: ["/dashboard/notifications/analytics"] }), parseSearch, stringifySearch });
    const { findByText } = render(<rr.RouterProvider router={router} />);
    const a = (await findByText("go")).closest("a")!;
    expect(a.getAttribute("href")).toBe("/dashboard/notifications/analytics?from=0&to=9#top");
  });
  it("keeps the scroll position when the link says scroll={false}", () => {
    const { container } = render(<Link href="/dashboard/notifications/analytics" scroll={false}>go</Link>);
    expect(container.querySelector("a")!.dataset.keepScroll).toBe("1");
  });
  it("is a plain anchor with no router above it", async () => {
    vi.doUnmock("@tanstack/react-router");
    vi.resetModules();
    const { default: Bare } = await import("../link");
    const { container } = render(<Bare href="/dashboard/notifications/analytics?a=1">go</Bare>);
    expect(container.querySelector("a")!.getAttribute("href")).toBe("/dashboard/notifications/analytics?a=1");
  });
  it("accepts a url object", () => {
    const { container } = render(<Link href={{ pathname: "/menu", search: "?a=1" }}>m</Link>);
    expect(container.querySelector("a")!.getAttribute("href")).toBe("/menu?a=1");
  });
});

describe("useLinkStatus", () => {
  it("is not pending outside a link, as Next answers there", async () => {
    vi.resetModules();
    vi.doMock("@tanstack/react-router", () => ({ useRouter: () => ({}), Link: () => null, useRouterState: ({ select }: { select: (s: unknown) => unknown }) => select({ status: "pending", location: { pathname: "/x" } }) }));
    const { useLinkStatus } = await import("../link");
    const Probe = () => <p>{String(useLinkStatus().pending)}</p>;
    const { container } = render(<Probe />);
    expect(container.textContent).toBe("false");
  });
  it("is pending inside a routed link while the router loads that path", async () => {
    vi.resetModules();
    vi.doMock("@tanstack/react-router", () => ({
      useRouter: () => ({}),
      Link: ({ children }: { children?: React.ReactNode }) => <a>{children}</a>,
      useRouterState: ({ select }: { select: (s: unknown) => unknown }) => select({ status: "pending", location: { pathname: "/dashboard/notifications/analytics" } }),
    }));
    const { default: L, useLinkStatus } = await import("../link");
    const Probe = () => <span>{String(useLinkStatus().pending)}</span>;
    const { container } = render(
      <L href="/dashboard/notifications/analytics">
        <Probe />
      </L>,
    );
    expect(container.textContent).toBe("true");
  });
});
