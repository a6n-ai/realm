// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import { render } from "@/lib/web/test-render";
import { TimezoneProvider } from "@foundry/design-system/timezone-provider";
import type { RenewalListRow } from "@/lib/renewals/renewals.page-data.d1";
import { RenewalsList } from "./renewals-list";
vi.mock("./actions", () => ({}));
vi.mock("@/lib/web/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/dashboard/renewals",
  useSearchParams: () => new URLSearchParams(),
}));
const row: RenewalListRow = {
  orderPublicId: "ord_1", customerPublicId: "cus_1", code: "A1", customerName: "Asha", phone: "+16475550001",
  planName: "Plan", mealSize: "Regular", lastTiffin: null, planTotal: "100", status: "none", trial: false,
  track: null, trackSource: null, lostReason: null, nextFollowUpAt: null, laterBookedAt: null, lastActivity: null,
  priorPlans: 0, holds: 0, openTickets: 0, walletCoins: 0, totalSpent: "0", prevOrderTotal: null,
};
afterEach(cleanup);
describe("RenewalsList", () => {
  it("lists a plan that has no tiffins", () => {
    render(
      <TimezoneProvider tz="America/Toronto">
        <RenewalsList rows={[row]} total={1} page={0} size={25} trial={false} today="2026-11-11" spec={[]} canWallet canFinance />
      </TimezoneProvider>,
    );
    expect(screen.getAllByText("Asha").length).toBeGreaterThan(0);
    expect(screen.getAllByText("No tiffins").length).toBeGreaterThan(0);
  });
});
