"use client";

import { Info } from "lucide-react";
import { Alert, AlertDescription } from "@/components/reui/alert";
import { Button } from "@/components/kit";

export type PayOutcome =
  | { kind: "done" }
  | { kind: "confirm_surcharge"; surcharge: string; newTotal: string }
  | { kind: "busy" }
  | { kind: "error"; message: string };

export function SurchargeConfirm({ surcharge, newTotal, busy, onConfirm, onCancel }: {
  surcharge: string; newTotal: string; busy: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <Alert variant="info">
        <Info aria-hidden />
        <AlertDescription>Credit cards carry a ${surcharge} card fee. New total ${newTotal}. Debit cards have no fee.</AlertDescription>
      </Alert>
      <Button variant="primary" size="lg" className="w-full" pending={busy} disabled={busy} onClick={onConfirm}>
        Pay ${newTotal}
      </Button>
      <Button variant="quiet" size="lg" className="w-full" onClick={onCancel}>Use a different card</Button>
    </div>
  );
}
