// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/src/lib/relay-embed.fns", () => ({ countRelayAudience: vi.fn(), createRelayCampaign: vi.fn(), runRelayCampaign: vi.fn(), updateRelayCampaign: vi.fn() }));
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { RelayCampaignEditor } from "./relay-campaign-editor";

afterEach(cleanup);

describe("RelayCampaignEditor", () => {
  it("sends from the app's sender instead of asking for an address", () => {
    render(<RelayCampaignEditor brand="tiffin" lists={[]} audiences={{ lists: [], groups: [] }} senders={["info@tiffingrab.ca"]} />);
    expect(screen.getByText("info@tiffingrab.ca")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "From email" })).not.toBeInTheDocument();
  });
});
