// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { WizardSelections } from "@/lib/wizard/selections";
import type { CardCheckoutContext } from "@/lib/payments/card-checkout-context.d1";
import { Checkout } from "../checkout";
import { enterAddress } from "./address-helper";

vi.mock("@/components/app-currency", () => ({
  useAppCurrency: () => "CAD",
  useFormatMoney: () => (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toFixed(2)}`,
}));
vi.mock("@foundry/design-system/timezone-provider", () => ({ useTimezone: () => "America/Toronto" }));

const toast = vi.hoisted(() => Object.assign(vi.fn(), { error: vi.fn() }));
vi.mock("@foundry/ui/toast", () => ({ showError: vi.fn(), showFieldErrors: vi.fn(), toast }));
const mockRouter = { push: vi.fn(), replace: vi.fn() };
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => mockRouter }));

const payCheckout = vi.fn();
vi.mock("@/lib/checkout/actions", () => ({
  confirmSubscription: vi.fn(),
  payCheckout: (...a: unknown[]) => payCheckout(...a),
}));
vi.mock("@/lib/payments/pay-actions", () => ({ confirmReturn: vi.fn(), abandonCard: vi.fn(), newCustomerSession: vi.fn() }));
vi.mock("@/components/payments/etransfer-dialog", () => ({ EtransferDialog: () => null }));
vi.mock("@/components/payments/card-pay", () => {
  type P = { onPay: (s: { confirmationTokenId: string }, accept: boolean) => Promise<{ kind: string }>; children: ReactNode };
  let current: P;
  return {
    PaidSwitch: ({ children }: { children: ReactNode }) => <>{children}</>,
    CardPayProvider: (p: P) => { current = p; return <div>{p.children}</div>; },
    ExpressPay: () => null,
    useWarmStripe: () => undefined,
    CardPay: () => <button type="button" onClick={() => void current.onPay({ confirmationTokenId: "ctok_new" }, false)}>Pay now</button>,
  };
});

const reprice = vi.fn();
vi.mock("@/lib/wizard/actions", () => ({
  reprice: (...a: unknown[]) => reprice(...a),
  validatePostal: vi.fn().mockResolvedValue({ served: true, zone: { publicId: "zn_1", name: "Downtown", slotWindow: "6-8pm" } }),
}));

const pricing = { lineItems: [], adjustments: [], taxLines: [], taxTotal: 0, tiffinCount: 12, perTiffinPrice: 10, subtotal: 120, total: 120 };
const MEMBER = { fullName: "Jane Doe", email: "jane@example.com" };
const selections: WizardSelections = {
  planKey: "veg", mealSizeId: "msz_small_thali", frequencyKey: "mwf", eatingDays: ["mon", "wed", "fri"], persons: 1, mealSlots: [],
  includeSaturday: false, includeSunday: false, durationWeeks: 4, startDate: "2026-07-20",
};
const cardCtx: CardCheckoutContext = {
  publishableKey: "pk_test_x",
  methodLabel: "Credit or debit card",
  savedCards: [],
  prefill: { email: "jane@example.com", name: "Jane Doe", phone: null, address: { line1: "100 Queen St W", line2: "", city: "Toronto", state: "ON", postal_code: "M5H 2N2", country: "CA" } },
  feeNote: "+2.9% fee on credit cards",
};

describe("Checkout with an Indian cart", () => {
  beforeEach(() => {
    reprice.mockResolvedValue({ pricing, paymentMethods: [{ id: "stripe", label: "Stripe" }, { id: "cash", label: "Cash" }], coinBalance: null, appliedCoupons: [] });
    payCheckout.mockResolvedValue({ paymentPublicId: "pay_1", deploymentId: "dep_1", result: { kind: "succeeded" } });
  });
  afterEach(() => { cleanup(); sessionStorage.clear(); vi.clearAllMocks(); });

  it("pins the Indian glance and payload", async () => {
    render(
      <Checkout
        defaultCountry="CA"
        prefill={MEMBER}
        cardContext={cardCtx}
        handoff={{ selections, origin: "subscribe", planSteps: ["Meals", "Schedule", "Start"], onEditPlan: vi.fn() }}
      />,
    );
    fireEvent.change(await screen.findByLabelText(/phone/i), { target: { value: "4165551234" } });
    await enterAddress("M5H 1A1");
    const next = screen.getByRole("button", { name: /continue to payment/i });
    await waitFor(() => expect(next.getAttribute("aria-disabled")).toBeNull());
    fireEvent.click(next);
    await screen.findByText("Cash");

    expect(screen.getByText(/^12 tiffins · 3 a week · Starts .+/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Pay now" }));
    await waitFor(() => expect(payCheckout).toHaveBeenCalledTimes(1));
    const sent = payCheckout.mock.calls[0]![0] as { selections: Record<string, unknown> };
    expect(sent.selections).not.toHaveProperty("unitsPerDelivery");
    expect(sent.selections).not.toHaveProperty("dishPicks");
  });
});
