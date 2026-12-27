// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const preview = vi.fn();
const charge = vi.fn();
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@foundry/ui/toast", () => ({ showError: vi.fn(), showFieldErrors: vi.fn(), toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("../actions", () => ({ cancelAddonLinkAction: vi.fn(), regenerateAddonLinkAction: vi.fn() }));
vi.mock("../../../payments/actions", () => ({
  updatePaymentReferenceAction: vi.fn(),
  rejectPaymentAction: vi.fn(),
  sendPaymentReminderAction: vi.fn(),
  verifyPaymentAction: vi.fn(),
}));
vi.mock("../../../payments/stripe/actions", () => ({
  previewSavedCardAction: (...a: unknown[]) => preview(...a),
  chargeSavedCardAction: (...a: unknown[]) => charge(...a),
  checkStatusAction: vi.fn(),
  refundAction: vi.fn(),
}));
vi.mock("@/components/customer/wallet/claim-payment", () => ({ ClaimPayment: () => null }));

const { PaymentsPanel } = await import("../payments-panel");

const payment = {
  publicId: "pay_1", amount: "51.98", status: "awaiting_payment", method: "stripe", reference: null,
  proof: null, claimedAt: null, capturedAt: null, createdAt: 0, note: null, proofThumbUrl: null, proofHref: null,
  surchargeAmount: "0", addonRequest: null, expiresAt: null,
};
const mount = () =>
  render(<PaymentsPanel orderId="ord_1" deploymentId="SUB-1" orderTotal={100} currency="CAD" timezone="America/Toronto" checkoutMethodLabel={null} pricingSnapshot={null} payments={[payment as never]} now={0} canCharge />);

describe("charge saved card", () => {
  afterEach(() => (cleanup(), preview.mockReset(), charge.mockReset()));

  it("charges only after the dialog is confirmed, with the card and amount it showed", async () => {
    preview.mockResolvedValue({ ok: true, customerName: "Asha Rao", orderRef: "SUB-1", amountCents: 5198, card: { paymentMethodId: "pm_1", brand: "visa", last4: "3683" } });
    charge.mockResolvedValue({ ok: true, kind: "succeeded" });
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Charge saved card" }));
    const confirm = await screen.findByRole("button", { name: "Charge $51.98" });
    expect(screen.getByText(/••3683/)).toBeInTheDocument();
    expect(charge).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    await waitFor(() => expect(charge).toHaveBeenCalledWith("pay_1", { paymentMethodId: "pm_1", amountCents: 5198 }));
  });

  it("offers no charge button without a saved card", async () => {
    preview.mockResolvedValue({ ok: true, customerName: "Asha Rao", orderRef: "SUB-1", amountCents: 5198, card: null });
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Charge saved card" }));
    expect(await screen.findByText(/no saved card/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Charge \$/ })).toBeNull();
    expect(charge).not.toHaveBeenCalled();
  });
});
