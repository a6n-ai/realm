// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@foundry/ui/toast", () => ({ showError: vi.fn(), showFieldErrors: vi.fn(), toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("../../../_order/actions", () => ({ emailPaymentLinkAction: vi.fn() }));
vi.mock("../actions", () => ({
  quoteOrderAddonsAction: vi.fn(async () => ({
    ok: true,
    quote: { openTiffins: 23, lines: [{ label: "Roti ×4", amount: 46 }], addonSubtotal: 46, taxTotal: 5.98, amountDue: 51.98, newTotal: 275.95 },
  })),
  addOrderAddonsAction: vi.fn(async () => ({
    ok: true,
    link: { paymentPublicId: "pay_1", payUrl: "https://app.example.com/me/pay/pay_1", message: "Hi Asha! Please pay" },
  })),
}));

const { AddAddonsControl } = await import("../add-addons-control");

const control = (enabled: boolean) => (
  <AddAddonsControl
    orderId="ord_1"
    deploymentId="SUB-1"
    enabled={enabled}
    options={[{ key: "roti", name: "Roti", pricePerTiffin: 0.5, maxQty: 8, existingQty: 0 }]}
    methods={[{ id: "stripe", label: "Card", requireProof: false }]}
    defaultMethodId="stripe"
    currency="CAD"
  />
);

describe("add-on payment link", () => {
  afterEach(cleanup);

  it("shows the link and WhatsApp message, and keeps them after the order stops taking add-ons", async () => {
    const { rerender } = render(control(true));
    fireEvent.click(screen.getByRole("button", { name: "Add-ons" }));
    fireEvent.click(await screen.findByRole("button", { name: "More Roti" }));
    const create = await screen.findByRole("button", { name: "Create payment link" });
    await vi.waitFor(() => expect(create).toBeEnabled());
    fireEvent.click(create);
    expect(await screen.findByText("Payment link created")).toBeInTheDocument();

    rerender(control(false));
    expect(screen.getByText("Hi Asha! Please pay")).toBeInTheDocument();
    expect(screen.getByText("https://app.example.com/me/pay/pay_1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy WhatsApp message" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add-ons" })).toBeNull();
  });
});
