// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const stub = (name: string) => () => <div>{name}</div>;
vi.mock("@foundry/design-system", async (orig) => ({ ...(await orig<typeof import("@foundry/design-system")>()), BackButton: stub("back") }));
vi.mock("@relay/engine/ui/campaign-analytics", () => ({ CampaignAnalytics: stub("analytics") }));
vi.mock("@relay/engine/ui/campaign-complete-button", () => ({ CampaignCompleteButton: stub("complete") }));
vi.mock("@relay/engine/ui/campaign-content-section", () => ({ CampaignContentSection: stub("content") }));
vi.mock("@relay/engine/ui/campaign-delete-button", () => ({ CampaignDeleteButton: stub("delete") }));
vi.mock("@relay/engine/ui/campaign-duplicate-button", () => ({ CampaignDuplicateButton: stub("Duplicate button") }));
vi.mock("@relay/engine/ui/campaign-flow/campaign-flow", () => ({ CampaignFlow: stub("Send flow") }));
vi.mock("@relay/engine/ui/campaign-flow/steps", () => ({ parseStep: (s: unknown) => s }));
vi.mock("@relay/engine/ui/campaign-retrigger-button", () => ({ CampaignRetriggerButton: stub("Retrigger button") }));
vi.mock("@relay/engine/ui/campaign-retry-failed-button", () => ({ CampaignRetryFailedButton: stub("retry") }));
vi.mock("@relay/engine/ui/date", () => ({ formatConsentDate: () => "" }));
vi.mock("../../app/(dashboard)/dashboard/notifications/resubscribe-link-button", () => ({ ResubscribeLinkButton: stub("resub") }));
vi.mock("../../app/(dashboard)/dashboard/notifications/campaigns/[id]/refresh-results-button", () => ({ RefreshResultsButton: stub("refresh") }));

const { CampaignView } = await import("../../app/(dashboard)/dashboard/notifications/campaigns/[id]/campaign-view");

afterEach(cleanup);

const detail = (over: object) =>
  ({ publicId: "c1", name: "Spring", status: "draft", isSystem: false, sendable: true, failedCount: 0, staleGroupNames: [], content: [], previewContent: [], lists: [], timeZone: "UTC", from: null, footer: null, unsubscribes: [], counts: {}, channels: ["email"], brand: "tiffingrab", audience: null, sentAt: null, ...over }) as never;

const view = (over: object, closed?: boolean) => render(<CampaignView detail={detail(over)} step={undefined} bulkRuns={null} logs={null} closed={closed} />);

describe("CampaignView when the brand's campaigns now go through Relay", () => {
  it("a draft shows the Relay notice instead of the send flow", () => {
    view({}, true);
    expect(screen.queryByText("Send flow")).not.toBeInTheDocument();
    expect(screen.getByText(/Relay is not set up yet/)).toBeInTheDocument();
  });

  it("a sent campaign stays readable but loses duplicate and retrigger", () => {
    view({ status: "sent", sendable: false }, true);
    expect(screen.queryByText("Duplicate button")).not.toBeInTheDocument();
    expect(screen.queryByText("Retrigger button")).not.toBeInTheDocument();
    expect(screen.getByText("analytics")).toBeInTheDocument();
  });

  it("is unchanged when the flag is off", () => {
    view({});
    expect(screen.getByText("Send flow")).toBeInTheDocument();
    cleanup();
    view({ status: "sent", sendable: false });
    expect(screen.getByText("Duplicate button")).toBeInTheDocument();
    expect(screen.getByText("Retrigger button")).toBeInTheDocument();
    expect(screen.queryByText(/not set up yet/)).not.toBeInTheDocument();
  });
});
