// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", async (orig) => ({
  ...(await orig<typeof import("@tanstack/react-router")>()),
  Await: ({ children }: { children: (v: null) => unknown }) => children(null),
}));
vi.mock("../lib/campaigns.fns", () => ({ loadCampaigns: vi.fn(), loadSesQuota: vi.fn() }));
vi.mock("../lib/relay-embed.fns", () => ({ loadRelayCampaignsPage: vi.fn() }));
vi.mock("@/app/(dashboard)/dashboard/notifications/campaigns/(index)/loading", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/dashboard/notifications/campaigns/campaigns-table", () => ({ CampaignsTable: () => <div>Old table</div> }));
vi.mock("@/app/(dashboard)/dashboard/notifications/campaigns/new-campaign-buttons", () => ({ NewCampaignButtons: () => <button type="button">New campaign</button> }));
vi.mock("@/app/(dashboard)/dashboard/notifications/campaigns/ses-quota-cards", () => ({ SesQuotaCards: () => null }));
vi.mock("@/app/(dashboard)/dashboard/settings/_components/site-picker", () => ({ SitePicker: () => null }));
vi.mock("@/components/filters/section-date-range", () => ({ SectionDateRange: () => null }));
vi.mock("@/components/campaigns/relay-campaigns-screen", () => ({ EarlierCampaignsLink: () => <a href="/earlier">View earlier campaigns</a> }));
vi.mock("@/components/campaigns/relay-campaign-list", () => ({ RelayCampaignList: () => <div>Relay list</div> }));

const { Route } = await import("../routes/dashboard/notifications/campaigns/index");

afterEach(cleanup);

const show = (data: object, search: object = {}) => {
  vi.spyOn(Route, "useLoaderData").mockReturnValue(data as never);
  vi.spyOn(Route, "useSearch").mockReturnValue(search as never);
  const Page = Route.options.component as () => React.ReactElement;
  render(<Page />);
};

const old = { relay: false, quota: Promise.resolve(null), table: {}, buttons: {} };

describe("campaigns list page", () => {
  it("flag on but Relay not set up: says so and offers no way to create a campaign", () => {
    show({ ...old, mode: { brand: "tiffin", onRelay: false, anyOn: true, gated: true } });
    expect(screen.getByText(/Relay is not set up yet\. Ask an admin to finish the setup/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New campaign" })).not.toBeInTheDocument();
    expect(screen.getByText("Old table")).toBeInTheDocument();
  });

  it("flag off: today's page, create buttons and no notice", () => {
    show({ ...old, mode: { brand: "tiffin", onRelay: false, anyOn: false, gated: false } });
    expect(screen.getByRole("button", { name: "New campaign" })).toBeInTheDocument();
    expect(screen.queryByText(/not set up yet/)).not.toBeInTheDocument();
  });

  it("earlier campaigns (?legacy) on a working Relay brand show no setup notice", () => {
    show({ ...old, mode: { brand: "tiffin", onRelay: true, anyOn: true, gated: true } }, { legacy: "1" });
    expect(screen.queryByText(/not set up yet/)).not.toBeInTheDocument();
  });

  it("tells the operator what to do when the email-group link lands on the Relay list", () => {
    show({ relay: true, list: { rows: [], nextCursor: null }, mode: { brand: "tiffin", onRelay: true, anyOn: true, gated: true } }, { emailGroup: "grp_1" });
    expect(screen.getByText("Relay list")).toBeInTheDocument();
    expect(screen.getByText("Email this group: choose New campaign, then pick this customer group as the audience.")).toBeInTheDocument();
  });

  it("shows no group notice on the Relay list without the link", () => {
    show({ relay: true, list: { rows: [], nextCursor: null }, mode: { brand: "tiffin", onRelay: true, anyOn: true, gated: true } });
    expect(screen.queryByText(/Email this group/)).not.toBeInTheDocument();
    expect(screen.getByText("View earlier campaigns")).toBeInTheDocument();
  });
});
