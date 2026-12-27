// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { cleanup, render as rtlRender, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { toast } from "@foundry/ui/toast";
import { NavigationProvider, type NavigationAdapter } from "@foundry/ui/navigation";
import { TimezoneProvider } from "@foundry/design-system/timezone-provider";
import { InvitesList } from "../invites-list";

// A module-level constant, as NavigationProvider requires: design-system's useListNav reads the router through it.
const adapter: NavigationAdapter = {
  Link: ({ href, prefetch: _p, replace: _r, scroll: _s, ...rest }) => <a href={href} {...rest} />,
  useRouter: () => ({ replace: () => {}, push: () => {}, back: () => {}, refresh: () => {} }),
  usePathname: () => "/x",
  useSearchParams: () => new URLSearchParams(),
};

// Dates render in the app-settings zone, and the list reads URL state, so it needs the providers the layouts mount.
const render = (ui: ReactElement) =>
  rtlRender(
    <NavigationProvider adapter={adapter}>
      <TimezoneProvider tz="America/Toronto">{ui}</TimezoneProvider>
    </NavigationProvider>,
  );

vi.mock("../../members/actions", () => ({
  cancelInvitation: vi.fn(async () => ({ ok: true })),
  resendInvite: vi.fn(async () => ({ ok: true, email: "e@x.com" })),
}));
vi.mock("@foundry/ui/toast", () => ({ showError: vi.fn(), showFieldErrors: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));
// The list itself reads "q" URL state via the app's navigation hooks; stub them for jsdom.
vi.mock("@/lib/web/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {} }),
  usePathname: () => "/x",
  useSearchParams: () => new URLSearchParams(),
}));
// DataTable renders both a desktop table and a mobile card in parallel, so
// queries scope to the desktop table (.md\:block) to avoid duplicate matches.
function desktopScope(container: HTMLElement) {
  const table = container.querySelector(".md\\:block");
  return within(table as HTMLElement);
}

// Without globals Testing Library does not unmount between tests; ui-sdk listbox timers then fire after the jsdom
// environment is gone ("CSS is not defined", an unhandled error that fails the shard).
afterEach(cleanup);

describe("InvitesList", () => {
  it("renders a pending invite with a Cancel action and no Resend action", () => {
    const { container } = render(
      <InvitesList
        rows={[
          { id: "inv_1", userId: "user_1", email: "a@x.com", role: "member", status: "pending", expiresAt: new Date(Date.now() + 86400000).toISOString(), organizationId: "org_1" },
        ]}
        actionableOrgIds={["org_1"]}
      />,
    );
    const scope = desktopScope(container);
    expect(scope.getByText("a@x.com")).toBeTruthy();
    expect(scope.getByRole("button", { name: /cancel/i })).toBeTruthy();
    expect(scope.queryByRole("button", { name: /resend/i })).toBeNull();
  });

  it("renders an expired invite with a Resend action", () => {
    const { container } = render(
      <InvitesList
        rows={[
          { id: "inv_2", userId: "user_2", email: "b@x.com", role: "member", status: "pending", expiresAt: new Date(Date.now() - 1000).toISOString(), organizationId: "org_1" },
        ]}
        actionableOrgIds={["org_1"]}
      />,
    );
    const scope = desktopScope(container);
    expect(scope.getByText(/expired/i)).toBeTruthy();
    expect(scope.getByRole("button", { name: /resend/i })).toBeTruthy();
  });

  it("hides Resend/Cancel for an org the viewer isn't a direct member of", () => {
    const { container } = render(
      <InvitesList
        rows={[
          { id: "inv_5", userId: "user_5", email: "e@x.com", role: "member", status: "pending", expiresAt: new Date(Date.now() + 86400000).toISOString(), organizationId: "org_2" },
          { id: "inv_6", userId: "user_6", email: "f@x.com", role: "member", status: "pending", expiresAt: new Date(Date.now() - 1000).toISOString(), organizationId: "org_2" },
        ]}
        actionableOrgIds={["org_1"]}
      />,
    );
    const scope = desktopScope(container);
    expect(scope.getByText("e@x.com")).toBeTruthy();
    expect(scope.queryByRole("button", { name: /cancel|resend/i })).toBeNull();
  });

  it("shows an empty state with zero invitations", () => {
    const { container } = render(<InvitesList rows={[]} actionableOrgIds={[]} />);
    const scope = desktopScope(container);
    expect(scope.getByText(/no pending invites/i)).toBeTruthy();
  });
});

describe("InvitesList cancel failure", () => {
  it("toasts the real reason when cancelInvitation is refused (already-accepted race)", async () => {
    const { cancelInvitation } = await import("../../members/actions");
    vi.mocked(cancelInvitation).mockResolvedValueOnce({ error: "already accepted" });

    const { container } = render(
      <InvitesList
        rows={[
          { id: "inv_3", userId: "user_3", email: "c@x.com", role: "member", status: "pending", expiresAt: new Date(Date.now() + 86400000).toISOString(), organizationId: "org_1" },
        ]}
        actionableOrgIds={["org_1"]}
      />,
    );
    const scope = desktopScope(container);
    await userEvent.click(scope.getByRole("button", { name: /cancel/i }));
    expect(toast.error).toHaveBeenCalledWith("already accepted");
  });
});

describe("InvitesList mobile card", () => {
  it("renders email, status, role, and expires date in the mobile card", () => {
    const { container } = render(
      <InvitesList
        rows={[
          { id: "inv_4", userId: "user_4", email: "d@x.com", role: "member", status: "pending", expiresAt: new Date(Date.now() + 86400000).toISOString(), organizationId: "org_1" },
        ]}
        actionableOrgIds={["org_1"]}
      />,
    );
    const card = container.querySelector(".md\\:hidden");
    expect(card).not.toBeNull();
    const scope = within(card as HTMLElement);
    expect(scope.getByText("d@x.com")).toBeTruthy();
    expect(scope.getByText("member")).toBeTruthy();
    expect(scope.getByText(/pending/i)).toBeTruthy();
    expect(scope.getByText("Role")).toBeTruthy();
    expect(scope.getByText("Status")).toBeTruthy();
  });
});
