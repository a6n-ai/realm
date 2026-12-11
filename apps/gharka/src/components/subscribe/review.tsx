import { Button } from "@foundry/ui/button";
import { useEffect, useState } from "react";
import type { Profile } from "../../lib/subscribe/customer";
import { overlapFn } from "../../lib/subscribe/me.fns";

/** Step 6. Payment stays locked until Stripe is connected and tested: nothing here creates an order. */
export function Review({ profile, days, start, freq, homeUrl, onPickDate, onEdit }: { profile: Profile; days: number; start: string; freq?: string; homeUrl: string; onPickDate: () => void; onEdit: () => void }) {
  const [clash, setClash] = useState(false);
  useEffect(() => {
    let gone = false;
    overlapFn({ data: { days, start, freq } }).then(
      (v) => gone || setClash(v),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [days, start, freq]);
  const a = profile.address!;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <p className="type-title font-semibold">Delivering to {profile.name}</p>
        <p className="type-body text-muted-foreground">{[a.building, a.street, a.area, a.emirate].filter(Boolean).join(", ")}</p>
        <p className="type-body text-muted-foreground">{profile.phone}</p>
        <Button variant="link" className="h-11 self-start px-0" onClick={onEdit}>
          Change address
        </Button>
      </div>
      {clash ? (
        <p role="alert" className="type-body text-destructive">
          These dates overlap your current plan.{" "}
          <button type="button" onClick={onPickDate} className="font-medium underline underline-offset-4">
            Pick a later start date
          </button>
          .
        </p>
      ) : null}
      <div className="flex flex-col gap-3 border-t border-border pt-6">
        <Button size="lg" className="h-12 w-full rounded-full" disabled aria-describedby="pay-locked">
          Pay by card
        </Button>
        <p id="pay-locked" className="type-body-s text-muted-foreground">
          Online payment is not open yet. Nothing has been charged and no order has been placed.
        </p>
        <a href={homeUrl} className="inline-flex min-h-11 items-center self-start type-label font-medium underline underline-offset-4">
          Go to my plan
        </a>
      </div>
    </div>
  );
}
