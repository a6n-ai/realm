// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const disconnect = vi.hoisted(() => vi.fn());
vi.mock("@/lib/whatsapp-service/customer-actions", () => ({ disconnectMyWhatsApp: disconnect }));
vi.mock("@/lib/account/actions", () => ({}));
vi.mock("@/lib/account/avatar-actions", () => ({}));
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));

import { ContactForm } from "../forms";

const HREF = "https://wa.me/16472449813?text=Manage%20my%20tiffins";
type WhatsApp = React.ComponentProps<typeof ContactForm>["whatsapp"];
const ui = (whatsapp: WhatsApp) => <ContactForm phone="+16475550142" email="asha@example.com" emailVerified phoneVerified={false} whatsapp={whatsapp} />;
const link = () => screen.queryByRole("link", { name: /Manage on WhatsApp/ });
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => void disconnect.mockReset().mockResolvedValue({ ok: true }));
afterEach(cleanup);

describe("WhatsApp in the account's Phone section", () => {
  it("opens the chat in a new tab, safely", () => {
    render(ui({ href: HREF, connected: false }));
    expect(link()).toHaveAttribute("href", HREF);
    expect(link()).toHaveAttribute("target", "_blank");
    expect(link()).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.queryByText("WhatsApp connected")).toBeNull();
    expect(screen.queryByRole("button", { name: /Disconnect/ })).toBeNull();
  });

  it("shows nothing without a link or a connection", () => {
    for (const none of [null, { href: null, connected: false }]) {
      render(ui(none));
      expect(screen.queryByText(/WhatsApp/)).toBeNull();
      cleanup();
    }
  });

  it("offers Disconnect without the chat link while the switch is off", () => {
    render(ui({ href: null, connected: true }));
    expect(screen.getByText("WhatsApp connected")).toBeInTheDocument();
    expect(link()).toBeNull();
    expect(button("Disconnect WhatsApp")).toBeInTheDocument();
  });

  it("says what disconnecting does, and does it only once confirmed", () => {
    render(ui({ href: HREF, connected: true }));
    fireEvent.click(button("Disconnect WhatsApp"));
    expect(screen.getByText(/no longer be able to see or change your tiffins.*Your plan stays the same.*connect again/)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Disconnect WhatsApp?" })).toHaveFocus();
    fireEvent.click(button("Keep connected"));
    expect(button("Disconnect WhatsApp")).toHaveFocus();
    expect(disconnect).not.toHaveBeenCalled();
  });

  it("shows the new state after disconnecting, and the old one again after reconnecting", async () => {
    const view = render(ui({ href: null, connected: true }));
    fireEvent.click(button("Disconnect WhatsApp"));
    fireEvent.click(button("Disconnect"));
    const done = await screen.findByText("WhatsApp is disconnected. Your plan hasn't changed.");
    expect(disconnect).toHaveBeenCalledWith();
    expect(refresh).toHaveBeenCalled();
    expect(screen.queryByText("WhatsApp connected")).toBeNull();
    await waitFor(() => expect(done.closest("[tabindex]")).toHaveFocus());
    view.rerender(ui({ href: null, connected: false }));
    expect(screen.getByText(/WhatsApp is disconnected/)).toBeInTheDocument();
    view.rerender(ui({ href: null, connected: true }));
    expect(screen.getByText("WhatsApp connected")).toBeInTheDocument();
    expect(screen.queryByText(/WhatsApp is disconnected/)).toBeNull();
  });

  it.each([
    ["a refusal", () => Promise.resolve({ error: "Session expired. Please log in again." }), "Session expired. Please log in again."],
    ["a lost connection", () => Promise.reject(new TypeError("Failed to fetch")), "Could not disconnect WhatsApp. Try again."],
  ])("shows %s inline and stays connected", async (_name, fail, message) => {
    disconnect.mockImplementation(fail);
    render(ui({ href: HREF, connected: true }));
    fireEvent.click(button("Disconnect WhatsApp"));
    fireEvent.click(button("Disconnect"));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByText("WhatsApp connected")).toBeInTheDocument();
    expect(button("Disconnect")).toHaveAccessibleDescription(message);
  });
});
