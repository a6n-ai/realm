import { Card } from "@foundry/ui/card";

// No "subscribe again" link here: a resubscribe link never expires, so it is only ever issued by staff, on
// request, to the person who asked.
export function UnsubscribeView({ applied, address }: { applied: boolean; address: string | null }) {
  return (
    <main className="mx-auto flex min-h-[80vh] max-w-xl items-center px-4 py-16">
      <Card className="border-foreground w-full rounded-3xl border-[1.5px] p-8 text-center shadow-[8px_8px_0_var(--primary)]">
        <h1 className="text-2xl font-bold tracking-tight">You&apos;re unsubscribed</h1>
        <p className="mt-3 text-muted-foreground">
          You will no longer receive marketing email from TiffinGrab. It can take a few minutes for
          anything already on its way to stop.
        </p>
        {applied && address && (
          <p className="mt-3 text-sm">
            <span className="font-medium break-all">{address}</span> is off our marketing list.
          </p>
        )}
        <p className="mt-4 text-sm text-muted-foreground">
          You will still get messages about orders you place — receipts, payment confirmations and
          delivery updates. Those aren&apos;t marketing, and we send them so you know what is happening
          with your own order.
        </p>
      </Card>
    </main>
  );
}
