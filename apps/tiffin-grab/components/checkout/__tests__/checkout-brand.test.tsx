// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { initialSelections, type WizardSelections } from "@/lib/wizard/selections";
import type { CardCheckoutContext } from "@/lib/payments/card-checkout-context.d1";
import { healthCatalog } from "@/components/health-form/__tests__/fixtures";
import { Checkout } from "../checkout";
import { enterAddress } from "./address-helper";

vi.mock("@/components/app-currency", () => ({
  useAppCurrency: () => "CAD",
  useFormatMoney: () => (n: number) => `$${n.toFixed(2)}`,
}));
vi.mock("@foundry/design-system/timezone-provider", () => ({ useTimezone: () => "America/Toronto" }));
vi.mock("@foundry/ui/toast", () => ({ showError: vi.fn(), showFieldErrors: vi.fn(), toast: Object.assign(vi.fn(), { error: vi.fn() }) }));
const mockRouter = { push: vi.fn(), replace: vi.fn() };
vi.mock("@/lib/web/navigation", () => ({ useRouter: () => mockRouter }));

const confirmSubscription = vi.fn();
vi.mock("@/lib/checkout/actions", () => ({ confirmSubscription: (...a: unknown[]) => confirmSubscription(...a), payCheckout: vi.fn() }));
vi.mock("@/lib/payments/pay-actions", () => ({ confirmReturn: vi.fn(), abandonCard: vi.fn(), newCustomerSession: vi.fn() }));
vi.mock("@/components/payments/etransfer-dialog", () => ({
  EtransferDialog: (p: { open: boolean; renderSubmitted: () => ReactNode }) => (p.open ? <div>{p.renderSubmitted()}</div> : null),
}));
vi.mock("@/components/payments/card-pay", () => ({
  PaidSwitch: ({ children }: { children: ReactNode }) => <>{children}</>,
  CardPayProvider: (p: { children: ReactNode }) => <div>{p.children}</div>,
  ExpressPay: () => null,
  useWarmStripe: () => undefined,
  CardPay: () => null,
}));
const reprice = vi.fn();
vi.mock("@/lib/wizard/actions", () => ({
  reprice: (...a: unknown[]) => reprice(...a),
  validatePostal: vi.fn().mockResolvedValue({ served: true, zone: { publicId: "zn_1", name: "Downtown", slotWindow: "6-8pm" } }),
}));

const pricing = { lineItems: [], adjustments: [], taxLines: [], taxTotal: 0, tiffinCount: 28, deliveryCount: 8, perTiffinPrice: 12, subtotal: 336, total: 336 };
const MEMBER = { fullName: "Jane Doe", email: "jane@example.com" };
const meals: WizardSelections = {
  ...initialSelections, planKey: "healthy", mealSizeId: "msz_a", frequencyKey: "sun_wed", eatingDays: [],
  durationWeeks: 4, startDate: "2026-12-13", unitsPerDelivery: [3, 4],
};
const indian: WizardSelections = {
  planKey: "veg", mealSizeId: "msz_small_thali", frequencyKey: "5_day", persons: 1, mealSlots: [],
  includeSaturday: false, includeSunday: false, durationWeeks: 1, startDate: "2026-07-20",
};
const cardCtx: CardCheckoutContext = {
  publishableKey: "pk_test_x",
  methodLabel: "Credit or debit card",
  savedCards: [],
  prefill: { email: "jane@example.com", name: "Jane Doe", phone: null, address: { line1: "100 Queen St W", line2: "", city: "Toronto", state: "ON", postal_code: "M5H 2N2", country: "CA" } },
  feeNote: "+2.9% fee on credit cards",
};

const homeLabels = () => screen.getAllByRole("link", { name: /home$/ }).map((l) => l.getAttribute("aria-label"));

async function toPaid(selections: WizardSelections, catalog?: ReturnType<typeof healthCatalog>) {
  render(<Checkout defaultCountry="CA" prefill={MEMBER} cardContext={cardCtx} catalog={catalog} handoff={{ selections, origin: "subscribe", planSteps: ["Meals"], onEditPlan: vi.fn() }} />);
  fireEvent.change(await screen.findByLabelText(/phone/i), { target: { value: "4165551234" } });
  const onCheckout = homeLabels();
  await enterAddress("M5H 1A1");
  const next = screen.getByRole("button", { name: /continue to payment/i });
  await waitFor(() => expect(next.getAttribute("aria-disabled")).toBeNull());
  fireEvent.click(next);
  fireEvent.click(await screen.findByRole("radio", { name: /e.transfer/i }));
  fireEvent.click(await screen.findByRole("button", { name: /confirm subscription/i }));
  await screen.findByTestId("paid-page");
  return { onCheckout, onPaid: homeLabels() };
}

describe("Checkout wordmark", () => {
  beforeEach(() => {
    reprice.mockResolvedValue({ pricing, paymentMethods: [{ id: "stripe", label: "Stripe" }, { id: "cash", label: "Cash" }, { id: "etransfer", label: "e-Transfer", payeeHandle: "pay@tiffin.ca", requireProof: true }], coinBalance: null, appliedCoupons: [] });
    confirmSubscription.mockResolvedValue({ waitlisted: false, deploymentId: "dep_2", publicId: "o", paymentPublicId: "pay_2" });
  });
  afterEach(() => { cleanup(); sessionStorage.clear(); vi.clearAllMocks(); });

  it("shows HealthGrab on the Health cart's checkout and paid screens, never TiffinGrab", async () => {
    const { onCheckout, onPaid } = await toPaid(meals, healthCatalog());
    expect(onCheckout).toEqual(["HealthGrab home"]);
    expect(onPaid).toEqual(["HealthGrab home"]);
  });

  it("keeps the TiffinGrab wordmark on the Indian cart's checkout and paid screens", async () => {
    const { onCheckout, onPaid } = await toPaid(indian);
    expect(onCheckout).toEqual(["TiffinGrab home"]);
    expect(onPaid).toEqual(["TiffinGrab home"]);
  });
});
