"use client";
import type { Subscription, SubscriptionWindow, TiffinCounts } from "@/lib/deliveries/customer-deliveries.service.d1";
import { ORDER_STATUS_LABEL } from "@/components/ds/order-status-badge";
import Link from "@/lib/web/link";
import { cn } from "@/components/kit/cn";
import { buttonClass } from "@/components/kit/button-class";
import { formatDateOnly } from "@/lib/format/datetime";
import { isQuantityOrder } from "@/lib/orders/ordering";

const HEX = /^#[0-9a-fA-F]{6}$/;
const shortDate = (iso: string) => formatDateOnly(iso, { mode: "short" });

export function windowLabel(w: SubscriptionWindow | undefined, today: string): string | null {
  if (!w) return null;
  if (w.next == null) return "Finished";
  return w.first > today ? `Starts ${shortDate(w.first)}` : `Running · to ${shortDate(w.last)}`;
}

const RENEW_SOON_DAYS = 7;

const MUTED = "text-[var(--muted-foreground)]";
const DOT: Record<string, string> = { ok: "var(--s-delivered,#10b981)", warn: "var(--s-vac,#d98a00)", bad: "var(--s-hold,#f43f5e)" };
const TONE: Record<string, keyof typeof DOT> = { active: "ok", upcoming: "ok", paused: "ok", waitlisted: "warn", payment_review: "warn", cancelled: "bad", rejected: "bad" };

export function PlanHeader({ name, sub, counts, renew, color, actions, plans, renewal }: {
  actions?: React.ReactNode;
  plans?: React.ReactNode;
  /** Replaces "Last tiffin in" and the Renew button. */
  renewal?: string | null;
  name?: string | null;
  sub: Subscription;
  counts: TiffinCounts;
  renew: number | null;
  color?: string;
}) {
  const dot = color ?? (sub.tagColor && HEX.test(sub.tagColor) ? sub.tagColor : null);
  const first = name?.trim().split(/\s+/)[0];
  const renewSoon = !renewal && renew != null && renew <= RENEW_SOON_DAYS;
  const quantity = isQuantityOrder(sub);
  const last = quantity ? "Last delivery" : "Last tiffin";
  return (
    <header className="mb-4 lg:mb-6">
      <div className="flex items-start justify-between gap-3">
        <h1 className="text-[clamp(28px,5vw,40px)] font-bold leading-[1.1] tracking-[-0.03em]">
          {first ? <>Hi, <em className="text-primary">{first}.</em></> : <>Your <em className="text-primary">trips.</em></>}
        </h1>
      </div>
      {plans}
      <div
        className="c-surface mt-4 rounded-[20px] bg-[var(--card,#fff)] px-4 py-3.5"
        style={dot ? { borderLeft: `4px solid ${dot}` } : undefined}
        data-testid="plan-card"
      >
        {/* A custom meal's name is its whole composition, too long for a phone title. */}
        <p className="text-title-2 font-bold leading-tight tracking-[-0.02em]" data-testid="plan-title">{sub.mealSizeCustom ? "Custom meal" : sub.mealSizeName}</p>
        {sub.mealSizeCustom && (
          <p className="mt-1 text-subhead leading-snug text-pretty text-[var(--muted-foreground)]" data-testid="plan-composition">{sub.mealSizeName}</p>
        )}
        <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-subhead tabular-nums" data-testid="plan-summary">
          <span aria-hidden className="size-2 rounded-full" style={{ background: DOT[TONE[sub.displayStatus] ?? ""] ?? "var(--muted-foreground)" }} />
          <span className="font-semibold">{ORDER_STATUS_LABEL[sub.displayStatus] ?? sub.displayStatus}</span>
          {[
            <span key="diet" className="inline-flex items-center gap-1.5">{dot && <span aria-hidden className="inline-block size-2 rounded-full" style={{ background: dot }} />}{sub.tagLabel || sub.planName}</span>,
            sub.trial ? "Trial" : null,
            sub.fullyPaused ? "All upcoming days paused" : null,
            ...(sub.addons ?? []).map((a) => `+ ${a.name}${a.qty > 1 ? ` ×${a.qty}` : ""}`),
            `${counts.remaining} of ${counts.total} ${quantity ? "meals" : "tiffins"} left`,
            counts.unscheduled ? `${counts.unscheduled} to reschedule` : null,
            counts.complimentary ? `incl. ${counts.complimentary} free` : null,
          ].filter(Boolean).map((x, i) => <span key={i} className={cn("inline-flex items-center gap-1.5", MUTED)}><span aria-hidden>·</span>{x}</span>)}
        </p>
        {(renewal || renew != null) && (
          <p className={cn("mt-0.5 text-footnote", MUTED)} data-testid="plan-renewal">
            {renewal ?? (renew === 0 ? `${last} today` : renew === 1 ? `${last} tomorrow` : `${last} in ${renew} days`)}
          </p>
        )}
        {(renewSoon || actions) && (
          <div className="mt-3 flex flex-wrap gap-2 pt-1 [&>*]:flex-auto lg:justify-end lg:[&>*]:flex-none" data-testid="plan-actions">
            {renewSoon && <Link href="/me/renew" className={buttonClass({ variant: "primary", className: "whitespace-nowrap" })}>Renew plan</Link>}
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}
