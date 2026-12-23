import { cn } from "@foundry/ui/cn";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { formatAed } from "../../lib/plan-builder";
import type { WalletEntryRow } from "../../lib/wallet/service";
import { dateTime } from "../payments/format";

const TYPE = { credit: "Credit added", debit: "Credit taken off", payment: "Paid an order", refund: "Refund back to wallet" } as const;

export function WalletHistory({ entries }: { entries: WalletEntryRow[] }) {
  if (!entries.length) return <p className="text-sm text-muted-foreground">No wallet movements yet.</p>;
  return (
    <ul className="grid divide-y">
      {entries.map((e) => (
        <li key={e.id} className="grid gap-0.5 py-2 text-sm">
          <span className="flex items-center justify-between gap-2">
            <span>{TYPE[e.type as keyof typeof TYPE] ?? e.type}</span>
            <span className={cn("font-mono tabular-nums", e.amountAed < 0 && "text-muted-foreground")}>{`${e.amountAed > 0 ? "+" : "−"}${formatAed(Math.abs(e.amountAed))}`}</span>
          </span>
          <span className="text-xs text-muted-foreground">
            {dateTime.format(e.createdAt)}
            {e.actorName ? ` · ${e.actorName}` : ""}
            {e.note ? ` · ${e.note}` : ""}
            {e.orderId ? (
              <>
                {" · "}
                <ConsoleLink to={`/app/staff/orders/${e.orderId}`} className="underline-offset-4 hover:underline">
                  order
                </ConsoleLink>
              </>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
