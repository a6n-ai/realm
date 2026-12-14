import { cn } from "@foundry/ui/cn";
import { Switch } from "@foundry/ui/switch";
import { toast } from "@foundry/ui/toast";
import { useState } from "react";
import { setMarketingFn } from "../../../lib/subscribe/account/account.fns";
import type { Marketing } from "../../../lib/subscribe/account/marketing";
import { CARD } from "../../home/parts";

const LOCKED = {
  unsubscribe: "You unsubscribed from a link in one of our emails. Use the resubscribe link there to turn this back on.",
  complaint: "One of our emails was marked as spam. Contact us to get them again.",
  bounce: "Our emails to you came back undelivered. Contact us.",
  kitchen: "The kitchen turned this off. Contact us.",
};

export function Notifications({ marketing }: { marketing: Marketing }) {
  const [now, setNow] = useState(marketing);
  const [pending, setPending] = useState(false);

  async function change(on: boolean) {
    setPending(true);
    try {
      const res = await setMarketingFn({ data: { on } });
      if (res) setNow(res);
      else toast.error("Your session ended. Sign in again.");
    } catch {
      toast.error("Could not save. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={cn(CARD, "flex flex-col gap-3 p-5 sm:p-8")}>
      <label className="flex min-h-11 items-center justify-between gap-4">
        <span>
          <span className="block type-body font-semibold">Offers and news by email</span>
          <span className="block type-caption text-muted-foreground">This does not change emails about your orders.</span>
        </span>
        <Switch checked={now.on} disabled={pending || Boolean(now.locked)} onCheckedChange={change} />
      </label>
      {now.locked && !now.on ? <p className="type-caption text-muted-foreground">{LOCKED[now.locked]}</p> : null}
    </div>
  );
}
