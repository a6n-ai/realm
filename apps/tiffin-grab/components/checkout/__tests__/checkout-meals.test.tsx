// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { initialSelections, type WizardSelections } from "@/lib/wizard/selections";
import { WIZARD_DISH_NAMES_KEY, WIZARD_ORIGIN_KEY, WIZARD_STORAGE_KEY } from "@/lib/wizard/session";
import type { CardCheckoutContext } from "@/lib/payments/card-checkout-context.d1";
import { healthCatalog } from "@/components/health-form/__tests__/fixtures";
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

const pricing = { lineItems: [], adjustments: [], taxLines: [], taxTotal: 0, tiffinCount: 28, deliveryCount: 8, perTiffinPrice: 12, subtotal: 336, total: 336 };
const MEMBER = { fullName: "Jane Doe", email: "jane@example.com" };
const selections: WizardSelections = {
  ...initialSelections, planKey: "healthy", mealSizeId: "msz_a", frequencyKey: "sun_wed", eatingDays: [],
  durationWeeks: 4, startDate: "2026-12-13", unitsPerDelivery: [3, 4],
  dishPicks: [{ delivery: 0, dishId: "d1", quantity: 2 }],
};
const cardCtx: CardCheckoutContext = {
  publishableKey: "pk_test_x",
  methodLabel: "Credit or debit card",
  savedCards: [],
  prefill: { email: "jane@example.com", name: "Jane Doe", phone: null, address: { line1: "100 Queen St W", line2: "", city: "Toronto", state: "ON", postal_code: "M5H 2N2", country: "CA" } },
  feeNote: "+2.9% fee on credit cards",
};

describe("Checkout with a meal cart", () => {
  beforeEach(() => {
    reprice.mockResolvedValue({ pricing, paymentMethods: [{ id: "stripe", label: "Stripe" }, { id: "cash", label: "Cash" }], coinBalance: null, appliedCoupons: [] });
    payCheckout.mockResolvedValue({ paymentPublicId: "pay_1", deploymentId: "dep_1", result: { kind: "succeeded" } });
  });
  afterEach(() => { cleanup(); sessionStorage.clear(); vi.clearAllMocks(); });

  it("opens Delivery for a stored meal cart", async () => {
    sessionStorage.setItem(WIZARD_STORAGE_KEY, JSON.stringify(selections));
    sessionStorage.setItem(WIZARD_ORIGIN_KEY, "subscribe");
    render(<Checkout defaultCountry="CA" prefill={MEMBER} catalog={healthCatalog()} />);
    expect(await screen.findByText("Where should we deliver?")).toBeTruthy();
    await waitFor(() => expect(reprice).toHaveBeenCalled());
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it("names a meal trial in meals, not days", async () => {
    const trial: WizardSelections = { ...selections, mealSizeId: "msz_trial", frequencyKey: "sun", durationWeeks: 1, trialDays: 3, unitsPerDelivery: undefined, dishPicks: undefined };
    render(
      <Checkout
        defaultCountry="CA"
        prefill={MEMBER}
        catalog={healthCatalog({ trial: true })}
        handoff={{ selections: trial, origin: "trial", planSteps: ["Meals"], onEditPlan: vi.fn() }}
      />,
    );
    await screen.findByText("Where should we deliver?");
    await waitFor(() => expect(reprice).toHaveBeenCalled());
    const summary = screen.getByLabelText("Order summary");
    expect(summary.textContent).toContain("Trial · 3 meals");
    expect(summary.textContent).not.toContain("3 days");
  });

  it("states meals on Payment and sends the split and dishes with payment", async () => {
    sessionStorage.setItem(WIZARD_DISH_NAMES_KEY, JSON.stringify({ d1: "Dish one" }));
    render(
      <Checkout
        defaultCountry="CA"
        prefill={MEMBER}
        cardContext={cardCtx}
        catalog={healthCatalog()}
        handoff={{ selections, origin: "subscribe", planSteps: ["Meals", "Schedule", "Start"], onEditPlan: vi.fn() }}
      />,
    );
    fireEvent.change(await screen.findByLabelText(/phone/i), { target: { value: "4165551234" } });
    await enterAddress("M5H 1A1");
    const next = screen.getByRole("button", { name: /continue to payment/i });
    await waitFor(() => expect(next.getAttribute("aria-disabled")).toBeNull());
    fireEvent.click(next);
    await screen.findByText("Cash");

    expect(screen.getByText(/^28 meals · 7 meals a week · Starts .+/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Pay now" }));
    await waitFor(() => expect(payCheckout).toHaveBeenCalledTimes(1));
    const sent = payCheckout.mock.calls[0]![0] as { selections: WizardSelections };
    expect(sent.selections.unitsPerDelivery).toEqual([3, 4]);
    expect(sent.selections.dishPicks).toEqual([{ delivery: 0, dishId: "d1", quantity: 2 }]);
  });
});
