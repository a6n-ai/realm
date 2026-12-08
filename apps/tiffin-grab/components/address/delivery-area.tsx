"use client";
import { useEffect, useState } from "react";
import { validatePostal } from "@/lib/wizard/actions";
import { isFullPostalCode } from "@/lib/catalog/postal";

export type DeliveryArea = { code: string; served: boolean; zone: string | null; slotWindow: string | null };

/** Null until the whole code is typed: zones match on the first three characters, but an order needs the full code. */
export function useDeliveryArea(postalCode: string | null | undefined): DeliveryArea | null {
  const code = (postalCode ?? "").replace(/\s+/g, "").toUpperCase();
  const [area, setArea] = useState<DeliveryArea | null>(null);
  useEffect(() => {
    if (!isFullPostalCode(code)) return;
    let live = true;
    validatePostal(code)
      .then((r) => live && setArea({ code, served: r.served, zone: r.zone?.name ?? null, slotWindow: r.zone?.slotWindow ?? null }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [code]);
  return area?.code === code ? area : null;
}

export function DeliveryAreaNote({ area }: { area: DeliveryArea | null }) {
  if (!area) return null;
  return area.served ? (
    <p role="status" className="text-footnote font-medium text-[var(--success,#1F7A4D)]">
      We deliver here{area.zone ? ` — ${area.zone}` : ""}.
    </p>
  ) : (
    <p role="status" className="text-destructive text-footnote font-medium">
      We don&apos;t deliver to {`${area.code.slice(0, 3)} ${area.code.slice(3)}`.trim()} yet.
    </p>
  );
}
