// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/src/lib/relay-embed.fns", () => ({ countRelayAudience: vi.fn().mockResolvedValue(1), createRelayCampaign: vi.fn(), runRelayCampaign: vi.fn(), updateRelayCampaign: vi.fn() }));
vi.mock("@/src/lib/relay-design.fns", () => ({
  openRelayTemplate: vi.fn(),
  reviewRelayDesign: vi.fn(async () => ({ ok: true, html: "<p>Hello</p>", checks: [] })),
  saveRelayDesign: vi.fn(async () => ({ ok: false, message: "Someone else changed this campaign." })),
  testRelayCampaign: vi.fn(async () => ({ ok: true })),
  undoRelayDesign: vi.fn(),
  uploadRelayImage: vi.fn(),
}));
// The editor is a page of its own in a frame; here a button stands in for typing.
vi.mock("@foundry/editor/client", () => ({
  Editor: ({ value, from, onChange }: { value: { subject: string }; from: string; onChange: (v: unknown) => void }) => (
    <button onClick={() => onChange({ ...value, subject: "New" })}>{`Editing ${value.subject} from ${from}`}</button>
  ),
}));
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import type { RelayCampaign } from "@/lib/relay/client";
import { saveRelayDesign } from "@/src/lib/relay-design.fns";
import { emptyDesign } from "@/lib/relay/empty-design";
import { RelayCampaignEditor } from "./relay-campaign-editor";

const design = { ...emptyDesign, value: { ...emptyDesign.value, subject: "Hi" }, rev: 2 };

afterEach(cleanup);

describe("RelayCampaignEditor", () => {
  it("sends from the app's sender instead of asking for an address", () => {
    render(<RelayCampaignEditor design={design} templates={[]} brand="tiffin" lists={[]} audiences={{ lists: [], groups: [] }} senders={["info@tiffingrab.ca"]} />);
    expect(screen.getByText("info@tiffingrab.ca")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "From email" })).not.toBeInTheDocument();
  });

  it("previews the footer with the app's name and postal address", async () => {
    const campaign = { id: "cmp_1", status: "draft", name: "Weekend", fromEmail: "info@tiffingrab.ca", subject: "Hi", html: "<p>Hello</p>", text: "Hello", segmentIds: [], audienceKind: "hook", audienceQuery: 'mix:{"a":1}' } as unknown as RelayCampaign;
    render(<RelayCampaignEditor design={design} templates={[]} brand="tiffin" campaign={campaign} lists={[]} audiences={{ lists: [], groups: [] }} senders={["info@tiffingrab.ca"]} footer={{ address: "130 Westmore Drive", names: { "info@tiffingrab.ca": "Tiffin Grab" } }} />);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByText("Active customers");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(document.querySelector("iframe")?.getAttribute("srcdoc")).toContain("subscribed to updates from Tiffin Grab."));
    expect(document.querySelector("iframe")!.getAttribute("srcdoc")).toContain("130 Westmore Drive");
  });

  it("opens the email in the editor, and says why a save was refused", async () => {
    const campaign = { id: "cmp_1", status: "draft", name: "Weekend", fromEmail: "info@tiffingrab.ca", subject: "Hi", html: "<p>Hello</p>", text: "Hello", segmentIds: [], audienceKind: "hook", audienceQuery: null } as unknown as RelayCampaign;
    render(<RelayCampaignEditor design={design} templates={[]} brand="tiffin" campaign={campaign} lists={[]} audiences={{ lists: [], groups: [] }} senders={["info@tiffingrab.ca"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Editing Hi from info@tiffingrab.ca" }));
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(saveRelayDesign).toHaveBeenCalledWith({ data: expect.objectContaining({ site: "tiffingrab", id: "cmp_1", rev: 2 }) }));
    expect(screen.queryByText("Draft saved")).not.toBeInTheDocument();
  });
});
