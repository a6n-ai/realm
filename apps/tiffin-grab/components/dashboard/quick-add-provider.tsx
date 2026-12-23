"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { toast } from "@foundry/ui/toast";
import dynamic from "@/lib/web/dynamic";
import { loadQuickAddData, type QuickAddData } from "@/app/(dashboard)/dashboard/_leads/quick-add-data";

// Lazy: these forms would otherwise ship on every dashboard page.
const importOrder = () => import("@/app/(dashboard)/dashboard/orders/new-order-sheet");
const importInquiry = () => import("@/app/(dashboard)/dashboard/inquiries/new-inquiry-form");
const importCustomer = () => import("@/app/(dashboard)/dashboard/customers/new-customer-sheet");
const NewOrderSheet = dynamic(() => importOrder().then((m) => m.NewOrderSheet), { ssr: false });
const AddInquirySheet = dynamic(() => importInquiry().then((m) => m.AddInquirySheet), { ssr: false });
const NewCustomerSheet = dynamic(() => importCustomer().then((m) => m.NewCustomerSheet), { ssr: false });

export type QuickAddKind = "order" | "inquiry" | "customer";

const QuickAddContext = createContext<((kind: QuickAddKind) => void) | null>(null);

export function useQuickAdd() {
  return useContext(QuickAddContext);
}

export function QuickAddProvider({ children }: { children: ReactNode }) {
  const [which, setWhich] = useState<QuickAddKind | null>(null);
  const [data, setData] = useState<QuickAddData | null>(null);
  const [loading, setLoading] = useState(false);

  const open = useCallback(
    async (kind: QuickAddKind) => {
      if (loading) return;
      if (data) {
        setWhich(kind);
        return;
      }
      setLoading(true);
      try {
        const [d] = await Promise.all([loadQuickAddData(), importOrder(), importInquiry(), importCustomer()]);
        setData(d);
        setWhich(kind);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Couldn't load the form");
      } finally {
        setLoading(false);
      }
    },
    [data, loading],
  );

  const close = (o: boolean) => {
    if (!o) setWhich(null);
  };

  return (
    <QuickAddContext.Provider value={open}>
      {children}
      {data && (
        <>
          <NewOrderSheet
            open={which === "order"}
            onOpenChange={close}
            defaultCountry={data.defaultCountry}
            sources={data.sources}
            catalog={data.catalog}
            categories={data.categories}
            currency={data.currency}
          />
          <AddInquirySheet
            open={which === "inquiry"}
            onOpenChange={close}
            defaultCountry={data.defaultCountry}
            timeZone={data.timezone}
            sources={data.sources}
            zones={data.zones}
            catalog={data.catalog}
          />
          <NewCustomerSheet
            open={which === "customer"}
            onOpenChange={close}
            defaultCountry={data.defaultCountry}
            sources={data.sources}
            catalog={data.catalog}
            enabledSlots={data.enabledSlots}
          />
        </>
      )}
    </QuickAddContext.Provider>
  );
}
