// @vitest-environment jsdom
import { Link, NavigationProvider, usePathname } from "@foundry/ui/navigation";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  useRouter: () => ({}),
  useRouterState: ({ select }: { select: (s: unknown) => unknown }) => select({ status: "idle", location: { pathname: "/dashboard/x" } }),
  Link: ({ to, children, ...rest }: { to: string; children?: React.ReactNode }) => (
    <a href={to} data-client="1" {...rest}>
      {children}
    </a>
  ),
}));

const { tanstackNavigation } = await import("../navigation");

afterEach(cleanup);

function Path() {
  return <span data-testid="path">{usePathname()}</span>;
}

describe("tanstackNavigation adapter", () => {
  it("renders a TanStack link for a ported path", () => {
    const { container } = render(
      <NavigationProvider adapter={tanstackNavigation}>
        <Link href="/dashboard/notifications/analytics">go</Link>
      </NavigationProvider>,
    );
    expect(container.querySelector("a")!.dataset.client).toBe("1");
  });
  it("renders a plain anchor for an unported path", () => {
    const { container } = render(
      <NavigationProvider adapter={tanstackNavigation}>
        <Link href="/not-a-route-here">go</Link>
      </NavigationProvider>,
    );
    const a = container.querySelector("a")!;
    expect(a.dataset.client).toBeUndefined();
    expect(a.getAttribute("href")).toBe("/not-a-route-here");
  });
  it("answers usePathname from the router state", () => {
    const { getByTestId } = render(
      <NavigationProvider adapter={tanstackNavigation}>
        <Path />
      </NavigationProvider>,
    );
    expect(getByTestId("path").textContent).toBe("/dashboard/x");
  });
});
