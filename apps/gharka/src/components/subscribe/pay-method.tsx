import { cn } from "@foundry/ui/cn";
import { Banknote, Check, CreditCard } from "lucide-react";
import { IconTile } from "./icon-tile";

export type PayBy = "card" | "cash";

const METHODS = {
  card: { title: "Pay by card", note: "Pay now with Stripe", Icon: CreditCard, tint: "amber" },
  cash: { title: "Cash on delivery", note: "Pay when your food arrives", Icon: Banknote, tint: "green" },
} as const;

/** How to pay, as cards. A native radio underneath keeps arrow keys and the accessible name. */
export function PayMethods({ methods, value, onChange }: { methods: PayBy[]; value: PayBy; onChange: (v: PayBy) => void }) {
  return (
    <fieldset>
      <legend className="type-title mb-3 font-semibold">Pay with</legend>
      <div className={cn("grid gap-3", methods.length > 1 && "sm:grid-cols-2")}>
        {methods.map((m) => {
          const { title, note, Icon, tint } = METHODS[m];
          const on = value === m;
          return (
            <label key={m} className={cn("flex min-h-16 cursor-pointer items-center gap-3 rounded-2xl border bg-card p-3 transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring", on ? "border-primary" : "border-border")}>
              <input type="radio" name="pay-by" value={m} checked={on} onChange={() => onChange(m)} className="sr-only" />
              <IconTile Icon={Icon} tint={tint} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="type-label font-semibold">{title}</span>
                <span className="type-caption text-muted-foreground">{note}</span>
              </span>
              {on ? <Check aria-hidden className="size-5 shrink-0 text-brand" /> : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
