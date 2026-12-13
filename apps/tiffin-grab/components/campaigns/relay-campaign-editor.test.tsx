// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/src/lib/relay-embed.fns", () => ({ countRelayAudience: vi.fn().mockResolvedValue(1), createRelayCampaign: vi.fn(), runRelayCampaign: vi.fn(), updateRelayCampaign: vi.fn() }));
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import type { RelayCampaign } from "@/lib/relay/client";
import { RelayCampaignEditor } from "./relay-campaign-editor";

afterEach(cleanup);

describe("RelayCampaignEditor", () => {
  it("sends from the app's sender instead of asking for an address", () => {
    render(<RelayCampaignEditor brand="tiffin" lists={[]} audiences={{ lists: [], groups: [] }} senders={["info@tiffingrab.ca"]} />);
    expect(screen.getByText("info@tiffingrab.ca")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "From email" })).not.toBeInTheDocument();
  });

  it("previews the footer with the app's name and postal address", async () => {
    const campaign = { id: "cmp_1", status: "draft", name: "Weekend", fromEmail: "info@tiffingrab.ca", subject: "Hi", html: "<p>Hello</p>", text: "Hello", listIds: [], audienceKind: "hook", audienceQuery: 'mix:{"a":1}' } as unknown as RelayCampaign;
    render(<RelayCampaignEditor brand="tiffin" campaign={campaign} lists={[]} audiences={{ lists: [], groups: [] }} senders={["info@tiffingrab.ca"]} footer={{ address: "130 Westmore Drive", names: { "info@tiffingrab.ca": "Tiffin Grab" } }} />);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByText("Active customers");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(document.querySelector("iframe")?.getAttribute("srcdoc")).toContain("subscribed to updates from Tiffin Grab."));
    expect(document.querySelector("iframe")!.getAttribute("srcdoc")).toContain("130 Westmore Drive");
  });
});
