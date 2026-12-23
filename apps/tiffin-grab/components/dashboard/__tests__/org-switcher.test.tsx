// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrgSwitcher } from "../org-switcher";

const switchTo = vi.hoisted(() => vi.fn(async (_id: string) => {}));
vi.mock("@/lib/auth/organization-actions", () => ({ switchActiveOrganization: switchTo }));
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@foundry/ui/dropdown-menu", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    DropdownMenu: Pass,
    DropdownMenuContent: Pass,
    DropdownMenuGroup: Pass,
    DropdownMenuTrigger: () => null,
    MenuGroupLabel: Pass,
    DropdownMenuItem: ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => <button onClick={onClick}>{children}</button>,
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("OrgSwitcher", () => {
  it("reloads the document after a switch, so no cached list of the old client stays", async () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { reload });
    render(<OrgSwitcher organizations={[{ id: "a", name: "Alpha" }, { id: "b", name: "Beta" }] as never} activeOrganizationId="a" />);
    fireEvent.click(screen.getByRole("button", { name: "Beta" }));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(switchTo).toHaveBeenCalledWith("b");
  });
});
