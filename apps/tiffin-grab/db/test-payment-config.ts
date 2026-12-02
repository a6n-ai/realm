type Method = { id: string; kind: string; label: string; taxes: unknown[]; enabled: boolean };
export type TestPaymentConfig = { methods: Method[] };

const ETRANSFER: Method = { id: "etransfer", kind: "manual", label: "Interac e-Transfer", taxes: [], enabled: true };

// seed.sql turns Cash on, and createOrder then demands a payment method. The db tests assume no rail is
// configured (simulated orders); the browser specs pick Interac e-Transfer on the payment step.
export function testPaymentConfig(mode: "db" | "e2e", current: TestPaymentConfig | null): TestPaymentConfig | null {
  if (mode === "db") return null;
  const methods = current?.methods ?? [];
  return methods.some((m) => m.id === "etransfer")
    ? { ...current, methods: methods.map((m) => (m.id === "etransfer" ? { ...m, enabled: true } : m)) }
    : { ...current, methods: [...methods, ETRANSFER] };
}
