// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expectToast } from "@/lib/testing/expect-toast";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RelayCampaignRow } from "@/lib/relay/client";

const load = vi.hoisted(() => vi.fn());
vi.mock("@/src/lib/relay-embed.fns", () => ({ loadRelayCampaigns: load }));
// DataTable and the facet pills read the router and the URL; the list's own behaviour is what is under test.
vi.mock("@foundry/design-system", () => ({
  DataTable: ({ rows, renderRow, rowKey, emptyMessage, actions }: { rows: unknown[]; renderRow: (r: unknown) => React.ReactNode; rowKey: (r: unknown) => string; emptyMessage: string; actions: React.ReactNode }) => (
    <div>
      {actions}
      {rows.length === 0 ? <p>{emptyMessage}</p> : <table><tbody>{rows.map((r) => <tr key={rowKey(r)}>{renderRow(r)}</tr>)}</tbody></table>}
    </div>
  ),
}));
vi.mock("@/components/filters/reui-facet-filters", () => ({ ReuiFacetFilters: () => null }));
vi.mock("@/components/dashboard/app-date", () => ({ AppDate: () => <>today</> }));
vi.mock("@/lib/web/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
vi.mock("@foundry/ui/table", () => ({ TableCell: ({ children }: { children: React.ReactNode }) => <td>{children}</td> }));

import { RelayCampaignList } from "./relay-campaign-list";

afterEach(() => {
  cleanup();
  load.mockReset();
});

const row = (id: string, name: string): RelayCampaignRow => ({ id, name, status: "sent", recipients: 12, scheduledAt: null, createdAt: 0, updatedAt: 0 });

describe("RelayCampaignList", () => {
  it("links each campaign to its page, carrying the brand", () => {
    render(<RelayCampaignList brand="health" initial={{ rows: [row("c1", "Spring")], nextCursor: null }} query={{}} />);
    expect(screen.getByRole("link", { name: "Spring" })).toHaveAttribute("href", "/dashboard/notifications/campaigns/c1?site=healthgrab");
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
  });

  it("loads the next page with the same search and status, and appends it", async () => {
    load.mockResolvedValue({ rows: [row("c2", "Summer")], nextCursor: null });
    render(<RelayCampaignList brand="tiffin" initial={{ rows: [row("c1", "Spring")], nextCursor: "cur1" }} query={{ q: "s", status: "sent" }} />);
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByText("Summer")).toBeInTheDocument();
    expect(screen.getByText("Spring")).toBeInTheDocument();
    expect(load).toHaveBeenCalledWith({ data: { site: "tiffingrab", q: "s", status: "sent", cursor: "cur1" } });
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
  });

  it("says so and keeps the button when a page fails to load", async () => {
    load.mockRejectedValue(new Error("boom"));
    render(<RelayCampaignList brand="tiffin" initial={{ rows: [row("c1", "Spring")], nextCursor: "cur1" }} query={{}} />);
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    await expectToast(/Could not load more campaigns/);
    expect(screen.getByRole("button", { name: "Load more" })).toBeEnabled();
  });
});
