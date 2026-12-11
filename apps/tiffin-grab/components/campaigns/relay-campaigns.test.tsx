// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MintResult } from "@/src/lib/relay-embed.fns";
import { RelayCampaigns } from "./relay-campaigns";

vi.mock("@/app/(dashboard)/dashboard/customer-groups/group-picker", () => ({ GroupPicker: () => null }));

afterEach(cleanup);

const row = { id: "c1", appId: "a1", name: "Spring sale", status: "draft", fromEmail: null, subject: "Hi", listIds: [], audienceKind: "lists", audienceQuery: null, scheduledAt: null, runSeq: 0, startedAt: null, finishedAt: null, recipients: 0, error: null, createdAt: 0, updatedAt: Date.now() };

const fakeFetch = () =>
  vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    void init;
    const path = new URL(String(url)).pathname;
    if (path === "/api/v1/campaigns") return new Response(JSON.stringify({ data: [row], nextCursor: null }), { status: 200 });
    return new Response(JSON.stringify({ error: "not found" }), { status: 404 });
  });

const ok = (token = "test-token"): MintResult => ({ ok: true, token, expiresAt: Date.now() + 60_000 });

const setup = (mint: (brand: "tiffin" | "health") => Promise<MintResult>, fetch = fakeFetch(), screenProp = { kind: "list" } as const) => {
  const onNavigate = vi.fn();
  render(<RelayCampaigns brand="health" screen={screenProp} mint={mint} onNavigate={onNavigate} fetch={fetch as unknown as typeof globalThis.fetch} />);
  return { onNavigate, fetch };
};

describe("RelayCampaigns with a token from the route", () => {
  it("uses that token for the first call and never asks the server to mint", async () => {
    const mint = vi.fn(async () => ok("minted-later"));
    const fetch = fakeFetch();
    render(<RelayCampaigns brand="health" screen={{ kind: "list" }} mint={mint} initial={ok("route-token")} onNavigate={vi.fn()} fetch={fetch as unknown as typeof globalThis.fetch} />);
    expect(await screen.findByText("Spring sale")).toBeInTheDocument();
    expect(mint).not.toHaveBeenCalled();
    expect((fetch.mock.calls[0]![1] as { headers: Record<string, string> }).headers.authorization).toBe("Bearer route-token");
  });

  it("shows the refusal the route saw without asking again", async () => {
    const mint = vi.fn(async () => ok());
    render(<RelayCampaigns brand="health" screen={{ kind: "list" }} mint={mint} initial={{ ok: false, code: "origin_not_allowed" }} onNavigate={vi.fn()} />);
    expect(await screen.findByText("This site is not allowed to use Relay yet.")).toBeInTheDocument();
    expect(mint).not.toHaveBeenCalled();
  });
});

describe("RelayCampaigns", () => {
  it("renders the campaigns for the brand once the token is minted, and sends that token", async () => {
    const mint = vi.fn(async () => ok("test-token-health"));
    const { fetch } = setup(mint);
    expect(await screen.findByText("Spring sale")).toBeInTheDocument();
    expect(mint).toHaveBeenCalledWith("health");
    expect(mint).toHaveBeenCalledTimes(1);
    const init = fetch.mock.calls[0]![1] as { headers: Record<string, string> };
    expect(init.headers.authorization).toBe("Bearer test-token-health");
  });

  it("opens a campaign and starts a new one through the navigation props", async () => {
    const { onNavigate } = setup(async () => ok());
    fireEvent.click(await screen.findByText("Spring sale"));
    expect(onNavigate).toHaveBeenCalledWith({ kind: "view", id: "c1" });
    fireEvent.click(screen.getByRole("button", { name: "Create campaign" }));
    expect(onNavigate).toHaveBeenCalledWith({ kind: "form" });
  });

  it("says the site is not allowed when Relay refused the origin, and shows no campaigns", async () => {
    const { fetch } = setup(async () => ({ ok: false, code: "origin_not_allowed" }));
    expect(await screen.findByText("This site is not allowed to use Relay yet.")).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("says Relay is not set up when the brand has no key", async () => {
    setup(async () => ({ ok: false, code: "not_configured" }));
    expect(await screen.findByText("Relay is not set up for this brand.")).toBeInTheDocument();
    expect(screen.queryByText("This site is not allowed to use Relay yet.")).toBeNull();
  });

  it("shows a plain retryable notice for any other refusal or a failed call, never the error text", async () => {
    const mint = vi.fn().mockRejectedValueOnce(new Error("secret detail rk_test")).mockResolvedValueOnce(ok());
    setup(mint);
    expect(await screen.findByText("Relay could not start. Try again in a moment.")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("secret detail");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Spring sale")).toBeInTheDocument();
  });

  it("asks for a fresh token when Relay says the first one ended", async () => {
    const mint = vi.fn().mockResolvedValueOnce(ok("test-token-1")).mockResolvedValueOnce(ok("test-token-2"));
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [row], nextCursor: null }), { status: 200 }));
    setup(mint, fetch as never);
    expect(await screen.findByText("Spring sale")).toBeInTheDocument();
    await waitFor(() => expect(mint).toHaveBeenCalledTimes(2));
  });
});
