// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const disconnect = vi.hoisted(() => vi.fn());
vi.mock("@/lib/whatsapp-service/customer-actions", () => ({ disconnectMyWhatsApp: disconnect }));
const read = vi.hoisted(() => vi.fn());
vi.mock("@/src/lib/customer-pages.fns", () => ({ loadMyWhatsApp: read }));
vi.mock("@/lib/account/actions", () => ({}));
vi.mock("@/lib/account/avatar-actions", () => ({}));
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));
const showError = vi.hoisted(() => vi.fn());
vi.mock("@foundry/ui/toast", async (original) => ({ ...(await original<object>()), showError }));

import { ContactForm } from "../forms";

const HREF = "https://wa.me/16472449813?text=Manage%20my%20tiffins";
type WhatsApp = React.ComponentProps<typeof ContactForm>["whatsapp"];
const ui = (whatsapp: WhatsApp) => <ContactForm phone="+16475550142" email="asha@example.com" emailVerified phoneVerified={false} whatsapp={whatsapp} />;
const link = () => screen.queryByRole("link", { name: /Manage on WhatsApp/ });
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  disconnect.mockReset().mockResolvedValue({ ok: true });
  refresh.mockClear();
  read.mockReset();
  showError.mockClear();
});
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
    const group = screen.getByRole("group", { name: "Disconnect WhatsApp?" });
    expect(group).toHaveFocus();
    expect(group).toHaveAccessibleDescription(/no longer be able to see or change your tiffins.*Your plan stays the same.*connect again/);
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
  ])("shows %s as a toast, and the confirm step stays open", async (_name, fail, message) => {
    disconnect.mockImplementation(fail);
    render(ui({ href: HREF, connected: true }));
    fireEvent.click(button("Disconnect WhatsApp"));
    fireEvent.click(button("Disconnect"));
    await waitFor(() => expect(showError).toHaveBeenCalledWith(message));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("WhatsApp connected")).toBeInTheDocument();
    expect(button("Disconnect")).toBeInTheDocument();
  });

  it("does not promise what WhatsApp cannot do while there is no link", () => {
    render(ui({ href: null, connected: true }));
    fireEvent.click(button("Disconnect WhatsApp"));
    expect(screen.getByRole("group", { name: "Disconnect WhatsApp?" })).toHaveAccessibleDescription("Disconnect WhatsApp from this account? Your plan stays the same.");
  });

  it("lets fresh data that says connected win, even when it never said otherwise", async () => {
    const view = render(ui({ href: HREF, connected: true }));
    fireEvent.click(button("Disconnect WhatsApp"));
    fireEvent.click(button("Disconnect"));
    await screen.findByText(/WhatsApp is disconnected/);
    view.rerender(ui({ href: HREF, connected: true }));
    expect(screen.getByText("WhatsApp connected")).toBeInTheDocument();
    expect(button("Disconnect WhatsApp")).toBeInTheDocument();
    view.rerender(ui({ href: HREF, connected: false }));
    expect(screen.queryByText(/WhatsApp is disconnected/)).toBeNull();
  });

  it.each([HREF, null])("keeps the confirmation when a refresh lands while disconnecting (href %s)", async (href) => {
    let finish = (_: { ok: true }) => {};
    disconnect.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const view = render(ui({ href, connected: true }));
    fireEvent.click(button("Disconnect WhatsApp"));
    fireEvent.click(button("Disconnect"));
    view.rerender(ui({ href, connected: true }));
    finish({ ok: true });
    expect(await screen.findByText(/WhatsApp is disconnected/)).toBeInTheDocument();
    expect(screen.queryByText("WhatsApp connected")).toBeNull();
    view.rerender(ui({ href, connected: false }));
    expect(screen.getByText(/WhatsApp is disconnected/)).toBeInTheDocument();
  });

  describe("coming back to the page", () => {
    const show = (state: "visible" | "hidden") => {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
      fireEvent(document, new Event("visibilitychange"));
    };
    /** Returns to the page; the read answers when the test says so. */
    const comeBack = () => {
      const answer = Promise.withResolvers<WhatsApp>();
      read.mockReturnValueOnce(answer.promise);
      show("visible");
      return { answer: (a: WhatsApp) => act(async () => answer.resolve(a)), fail: () => act(async () => answer.reject(new TypeError("Failed to fetch"))) };
    };
    const typed = () => screen.getByLabelText("Phone number");
    const type = () => fireEvent.change(typed(), { target: { value: "6475550199" } });
    const connected = () => screen.queryByText("WhatsApp connected");
    afterEach(() => void vi.restoreAllMocks());

    it("shows a new connection from a read of its own, never by reloading the page", async () => {
      render(ui({ href: HREF, connected: false }));
      type();
      show("hidden");
      expect(read).not.toHaveBeenCalled();
      await comeBack().answer({ href: HREF, connected: true });
      expect(button("Disconnect WhatsApp")).toBeInTheDocument();
      expect(typed()).toHaveValue("6475550199");
      expect(refresh).not.toHaveBeenCalled();
    });

    it.each(["fail", "answer"] as const)("keeps the card and the typed text, silently, when the read gives nothing (%s)", async (how) => {
      render(ui({ href: HREF, connected: true }));
      type();
      await comeBack()[how](null);
      expect(connected()).toBeInTheDocument();
      expect(link()).toBeInTheDocument();
      expect(typed()).toHaveValue("6475550199");
      expect(showError).not.toHaveBeenCalled();
    });

    it("ignores an answer that arrives after a disconnect it was asked before", async () => {
      render(ui({ href: HREF, connected: true }));
      const early = comeBack();
      fireEvent.click(button("Disconnect WhatsApp"));
      fireEvent.click(button("Disconnect"));
      await screen.findByText(/WhatsApp is disconnected/);
      await early.answer({ href: HREF, connected: true });
      expect(connected()).toBeNull();
      expect(screen.getByText(/WhatsApp is disconnected/)).toBeInTheDocument();
      await comeBack().answer({ href: HREF, connected: true });
      expect(connected()).toBeInTheDocument();
    });

    it("ignores an answer older than what is shown, from another read or from the page", async () => {
      const view = render(ui({ href: HREF, connected: false }));
      const [first, second] = [comeBack(), comeBack()];
      await second.answer({ href: HREF, connected: true });
      await first.answer({ href: HREF, connected: false });
      expect(connected()).toBeInTheDocument();
      const third = comeBack();
      view.rerender(ui({ href: HREF, connected: false }));
      await third.answer({ href: HREF, connected: true });
      expect(connected()).toBeNull();
    });

    it("leaves no listener behind", () => {
      render(ui({ href: HREF, connected: false })).unmount();
      show("visible");
      expect(read).not.toHaveBeenCalled();
    });
  });
});
