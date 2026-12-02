// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, replace, children, ...rest }: { to: string; replace?: boolean; children?: React.ReactNode }) => (
    <a href={to} data-client="1" data-replace={replace ? "1" : undefined} {...rest}>
      {children}
    </a>
  ),
}));

const { default: Link } = await import("../next-link");

describe("next/link shim", () => {
  it("navigates on the client to a path this Worker serves", () => {
    const { container } = render(<Link href="/dashboard/notifications/analytics?month=2026-12" replace>go</Link>);
    const a = container.querySelector("a")!;
    expect(a.getAttribute("href")).toBe("/dashboard/notifications/analytics?month=2026-12");
    expect(a.dataset.client).toBe("1");
    expect(a.dataset.replace).toBe("1");
  });
  it("renders a plain anchor for any other path, so the click is a full page load", () => {
    const { container } = render(<Link href="/dashboard/orders" prefetch={false} className="x">orders</Link>);
    const a = container.querySelector("a")!;
    expect(a.getAttribute("href")).toBe("/dashboard/orders");
    expect(a.dataset.client).toBeUndefined();
    expect(a.className).toBe("x");
  });
  it("accepts a url object", () => {
    const { container } = render(<Link href={{ pathname: "/menu", search: "?a=1" }}>m</Link>);
    expect(container.querySelector("a")!.getAttribute("href")).toBe("/menu?a=1");
  });
});
