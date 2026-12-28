// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { showError } from "@foundry/ui/toast";
import { ServiceSection, type ServiceView } from "../service-form";
import { checkWhatsAppService, saveWhatsAppService, setWhatsAppServiceOn } from "../service-actions";

const OK = { ok: true } as never;
const refresh = vi.fn();
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@foundry/ui/toast", () => ({ showError: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/web/dynamic", () => ({
  default: () => ({ value, onChange, defaultCountry: _d, ...rest }: { value: string; onChange: (v: string) => void; defaultCountry: string }) => <input value={value} onChange={(e) => onChange(e.target.value)} {...rest} />,
}));
vi.mock("../service-actions", () => ({ saveWhatsAppService: vi.fn(), setWhatsAppServiceOn: vi.fn(), checkWhatsAppService: vi.fn() }));

const NONE = { accessToken: false, appSecret: false, verifyToken: false };
const ALL = { accessToken: true, appSecret: true, verifyToken: true };
const EMPTY: ServiceView = { on: false, e164: "", phoneNumberId: "", formId: "", saved: NONE, disconnected: null, manageLink: null, webhookUrl: "https://app.example.test/api/webhooks/whatsapp" };
const SAVED: ServiceView = { ...EMPTY, e164: "16472449813", phoneNumberId: "111", formId: "222", saved: ALL };
const ON: ServiceView = { ...SAVED, on: true, manageLink: "https://wa.me/16472449813?text=Manage%20my%20tiffins" };

const section = (service: ServiceView, props: { installed?: boolean; chatNumber?: string } = {}) => <ServiceSection service={service} installed chatNumber="" {...props} />;
const theSwitch = () => screen.getByRole("switch");
const isOff = (el: HTMLElement) => el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true";
const check = () => screen.getByRole("button", { name: "Check connection" });

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("WhatsApp self-service section", () => {
  it("starts with the chat button's number, which still has to be saved", () => {
    render(section(EMPTY, { chatNumber: "14165550100" }));
    expect(screen.getByLabelText<HTMLInputElement>("Public number").value).toBe("+14165550100");
    expect(isOff(theSwitch())).toBe(true);
    expect(isOff(check())).toBe(true);
    expect(screen.getByText("Fill in and save every field first.")).toBeTruthy();
  });

  it("asks to save edits before checking or turning on", async () => {
    render(section(SAVED));
    expect(isOff(check())).toBe(false);
    await userEvent.type(screen.getByLabelText("Form ID"), "9");
    expect(isOff(check())).toBe(true);
    expect(isOff(theSwitch())).toBe(true);
    expect(screen.getAllByText(/save your changes first/i).length).toBeGreaterThan(0);
  });

  it("cannot be turned on while WhatsApp is not installed", () => {
    render(section(SAVED, { installed: false }));
    expect(isOff(theSwitch())).toBe(true);
  });

  it("shows on only when the server says so, and says why turning on failed in a toast", async () => {
    vi.mocked(setWhatsAppServiceOn).mockResolvedValue({ error: "The form is not published." });
    render(section(SAVED));
    await userEvent.click(theSwitch());
    await waitFor(() => expect(showError).toHaveBeenCalledWith("The form is not published."));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(theSwitch().getAttribute("aria-checked")).toBe("false");
    expect(refresh).toHaveBeenCalled();
  });

  it("keeps a colleague's newer values, and sends only what was edited here", async () => {
    vi.mocked(saveWhatsAppService).mockResolvedValue({ ok: true, turnedOff: false });
    const view = render(section(SAVED));
    await userEvent.type(screen.getByLabelText("App secret"), "test-secret");
    view.rerender(section({ ...ON, formId: "333" }));
    expect(screen.getByLabelText<HTMLInputElement>("Form ID").value).toBe("333");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saveWhatsAppService).toHaveBeenCalledWith({ appSecret: "test-secret" });
  });

  it("drops an edit that was typed back to the saved value", async () => {
    const view = render(section(SAVED));
    await userEvent.type(screen.getByLabelText("Form ID"), "9{Backspace}");
    view.rerender(section({ ...SAVED, formId: "333" }));
    expect(screen.getByLabelText<HTMLInputElement>("Form ID").value).toBe("333");
  });

  it("saves the number taken from the chat button, though nobody typed it", async () => {
    vi.mocked(saveWhatsAppService).mockResolvedValue({ ok: true, turnedOff: false });
    render(section(EMPTY, { chatNumber: "14165550100" }));
    await userEvent.type(screen.getByLabelText("Form ID"), "222");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saveWhatsAppService).toHaveBeenCalledWith({ e164: "+14165550100", formId: "222" });
  });

  it("warns while on that saving a checked value turns it off, but not for the other secrets", async () => {
    render(section(ON));
    await userEvent.type(screen.getByLabelText("App secret"), "x");
    expect(screen.queryByText(/saving this turns self-service off/i)).toBeNull();
    await userEvent.type(screen.getByLabelText("Form ID"), "9");
    expect(screen.getByText(/saving this turns self-service off/i)).toBeTruthy();
  });

  it("after a save turned it off, says so and offers to turn it on again", async () => {
    vi.mocked(saveWhatsAppService).mockResolvedValue({ ok: true, turnedOff: true });
    vi.mocked(setWhatsAppServiceOn).mockResolvedValue(OK);
    // The page did not know yet that a colleague had turned it on.
    const view = render(section(SAVED));
    await userEvent.type(screen.getByLabelText("Phone number ID"), "9");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    view.rerender(section({ ...SAVED, phoneNumberId: "1119" }));
    await userEvent.click(await screen.findByRole("button", { name: "Turn on again" }));
    expect(setWhatsAppServiceOn).toHaveBeenCalledWith(true);
    view.rerender(section({ ...ON, phoneNumberId: "1119" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Turn on again" })).toBeNull());
  });

  it("sends typed secrets once, then forgets them", async () => {
    vi.mocked(saveWhatsAppService).mockResolvedValue({ ok: true, turnedOff: false });
    render(section(SAVED));
    const token = screen.getByLabelText<HTMLInputElement>("Access token");
    await userEvent.type(token, "test-token");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saveWhatsAppService).toHaveBeenCalledWith({ accessToken: "test-token" });
    await waitFor(() => expect(token.value).toBe(""));
  });

  it("shows a refused value by its field", async () => {
    vi.mocked(saveWhatsAppService).mockResolvedValue({ error: "It has spaces in it.", errorCode: "appSecret" });
    render(section(SAVED));
    await userEvent.type(screen.getByLabelText("App secret"), "a b");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByLabelText("App secret").getAttribute("aria-invalid")).toBe("true"));
    expect(screen.getByRole("alert").textContent).toBe("It has spaces in it.");
    expect(showError).not.toHaveBeenCalled();
  });

  it("says in a toast that a save failed, and keeps what was typed", async () => {
    vi.mocked(saveWhatsAppService).mockResolvedValueOnce({ error: "Someone else just saved." }).mockRejectedValueOnce(new Error("offline"));
    render(section(SAVED));
    await userEvent.type(screen.getByLabelText("App secret"), "test-secret");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(showError).toHaveBeenLastCalledWith("Someone else just saved."));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(showError).toHaveBeenLastCalledWith("That did not go through. Check your internet connection and try again."));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText<HTMLInputElement>("App secret").value).toBe("test-secret");
  });

  it("says in a toast that turning on again failed", async () => {
    vi.mocked(saveWhatsAppService).mockResolvedValue({ ok: true, turnedOff: true });
    vi.mocked(setWhatsAppServiceOn).mockResolvedValue({ error: "The form is not published." });
    const view = render(section(SAVED));
    await userEvent.type(screen.getByLabelText("Phone number ID"), "9");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    view.rerender(section({ ...SAVED, phoneNumberId: "1119" }));
    await userEvent.click(await screen.findByRole("button", { name: "Turn on again" }));
    await waitFor(() => expect(showError).toHaveBeenCalledWith("The form is not published."));
    expect(screen.getByRole("alert").textContent).not.toContain("The form is not published.");
  });

  it("shows the result of the check", async () => {
    vi.mocked(checkWhatsAppService).mockResolvedValueOnce({ ok: true, passed: false, reason: "Could not reach Meta." }).mockResolvedValueOnce({ ok: true, passed: true });
    render(section(SAVED));
    await userEvent.click(check());
    expect((await screen.findByRole("alert")).textContent).toContain("Could not reach Meta.");
    expect(showError).not.toHaveBeenCalled();
    await userEvent.click(check());
    const status = (await screen.findByRole("status")).textContent;
    expect(status).toContain("does not test the app secret or the webhook");
    expect(status).toContain("from your own phone");
  });

  it("explains a disconnect in words, and shows the manage link only while on", () => {
    const view = render(section({ ...SAVED, disconnected: "PARTNER_REMOVED" }));
    expect(screen.getByRole("alert").textContent).toContain("Meta disconnected this number");
    expect(screen.queryByLabelText("Manage link")).toBeNull();
    view.rerender(section(ON));
    expect(screen.getByText(/send “manage” from your own phone/i)).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Manage link").value).toBe(ON.manageLink);
  });
});
