"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "@/lib/web/navigation";
import { toast } from "@foundry/ui/toast";
import { CheckCircle2Icon, DownloadIcon, SendIcon, TruckIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { Badge } from "@/components/reui/badge";
import { ListCard, ListCardRow } from "./list-card";
import { pullCompletionsAction, pullRoutesAction, pushDayAction, pushDaysAction, pushUnassignedAction, sendToCaravanAction, undoEarlyAction } from "./actions";
import type { PushResult } from "@/lib/optimoroute/push.pure";
import type { PullResult } from "@/lib/optimoroute/pull.pure";
import type { PullCompletionsResult } from "@/lib/optimoroute/completions.pure";
import type { SyncResult } from "@/lib/caravan/sync.d1";

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dayName = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
/** Monday to Sunday of the week holding `iso`. */
const weekOf = (iso: string) => {
  const sinceMonday = (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => addDays(iso, i - sinceMonday));
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// The three OptimoRoute steps in the order a dispatcher runs them, then the separate Caravan send when connected; each step keeps its own last result.
export function DayActions({ date, labelsCount, unassigned, caravanConnected }: { date: string; labelsCount: number; unassigned: string[]; caravanConnected: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [push, setPush] = useState<PushResult | null>(null);
  const [routes, setRoutes] = useState<PullResult | null>(null);
  const [done, setDone] = useState<PullCompletionsResult | null>(null);
  const [caravan, setCaravan] = useState<SyncResult | null>(null);
  // Which days ride this route; this day alone until the dispatcher picks more. Keyed by date so changing the date resets it.
  const [picked, setPicked] = useState<{ date: string; days: string[] }>({ date, days: [date] });
  const days = picked.date === date ? picked.days : [date];
  const week = weekOf(date);
  const toggle = (d: string) => setPicked({ date, days: days.includes(d) ? days.filter((x) => x !== d) : [...days, d] });

  function act<T extends object>(call: () => Promise<T | { error: string }>, onOk: (r: T) => void, failMsg: string) {
    startTransition(async () => {
      try {
        const r = await call();
        if ("error" in r) {
          toast.error(r.error);
          return;
        }
        onOk(r as T);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : failMsg);
      }
    });
  }

  const send = (only?: string[]) =>
    act<PushResult>(
      () => (only ? pushUnassignedAction(date, only) : pushDayAction(date)),
      (r) => {
        setPush(r);
        if (r.failed === 0) toast.success(`Sent ${plural(r.pushed, "stop")}`);
        else toast.error(`${r.failed} of ${r.pushed + r.failed} stops failed`);
      },
      "Push failed",
    );

  const sendDays = () =>
    act<PushResult>(
      () => pushDaysAction(date, days),
      (r) => {
        setPush(r);
        if (r.failed === 0) toast.success(`Sent ${plural(r.pushed, "stop")} for ${days.map(dayName).join(", ")} on this route`);
        else toast.error(`${r.failed} of ${r.pushed + r.failed} stops failed`);
      },
      "Push failed",
    );

  const undoEarly = () =>
    act<{ released: number; failed: number }>(
      () => undoEarlyAction(date),
      (r) => toast.success(r.released > 0 ? `${plural(r.released, "stop")} back on their own day` : "Nothing was sent early"),
      "Could not take the stops off",
    );

  const pullRoutes = () =>
    act<PullResult>(
      () => pullRoutesAction(date),
      (r) => {
        setRoutes(r);
        toast.success(r.matched > 0 ? `Assigned ${plural(r.matched, "stop")} to drivers` : "No planned routes found for this date yet");
      },
      "Pull failed",
    );

  const pullDone = () =>
    act<PullCompletionsResult>(
      () => pullCompletionsAction(date),
      (r) => {
        setDone(r);
        toast.success("Completions pulled");
      },
      "Completion pull failed",
    );

  const sendCaravan = () =>
    act<SyncResult>(
      () => sendToCaravanAction(date),
      (r) => {
        setCaravan(r);
        if (r.refused.length > 0) toast.error(`${plural(r.refused.length, "stop")} ${r.refused.length === 1 ? "was" : "were"} refused`);
        else toast.success(`Sent ${plural(r.sent, "stop")} to Caravan${r.removed > 0 ? `, removed ${r.removed}` : ""}`);
      },
      "Send to Caravan failed",
    );

  const failedDrops = done ? done.outcomes.filter((o) => o.action !== "confirmed").length : 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Step
          n={1}
          title="Send stops"
          help="Creates and updates stops on OptimoRoute. Never deletes. Tick the days to put on this route: a later day's deliveries ride it but stay on their own day everywhere else. Untick this day to leave its own stops out."
          action={
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap gap-1" role="group" aria-label="Days on this route">
                {week.map((d) => (
                  <Button
                    key={d}
                    size="sm"
                    variant={days.includes(d) ? "default" : "outline"}
                    aria-pressed={days.includes(d)}
                    disabled={pending || d < date}
                    onClick={() => toggle(d)}
                  >
                    {dayName(d)} {Number(d.slice(8))}
                  </Button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                {days.length === 1 && days[0] === date ? (
                  <Button onClick={() => send()} disabled={pending || labelsCount === 0}>
                    <SendIcon data-icon="inline-start" />
                    {pending ? "Working…" : `Send ${plural(labelsCount, "stop")}`}
                  </Button>
                ) : (
                  <Button onClick={sendDays} disabled={pending || days.length === 0}>
                    <SendIcon data-icon="inline-start" />
                    {pending ? "Working…" : `Send ${days.map(dayName).join(" + ") || "days"}`}
                  </Button>
                )}
                <Button variant="outline" onClick={() => send(unassigned)} disabled={pending || unassigned.length === 0}>
                  Push {unassigned.length} unassigned
                </Button>
                <Button variant="ghost" onClick={undoEarly} disabled={pending}>
                  Undo early
                </Button>
              </div>
            </div>
          }
        >
          {push ? (
            <>
              <Badge variant="success-light">Sent {push.pushed}</Badge>
              {push.failed > 0 ? <Badge variant="destructive-light">Failed {push.failed}</Badge> : null}
              {push.staleCount > 0 ? <Badge variant="warning-light">{push.staleCount} stale left in place</Badge> : null}
            </>
          ) : null}
        </Step>

        <Step
          n={2}
          title="Pull planned routes"
          help="Reads each stop's driver and order back, so labels print in van-loading order."
          action={
            <Button variant="outline" onClick={pullRoutes} disabled={pending}>
              <DownloadIcon data-icon="inline-start" /> Pull planned routes
            </Button>
          }
        >
          {routes ? (
            <>
              <Badge variant="success-light">Assigned {routes.matched}</Badge>
              {routes.cleared > 0 ? <Badge variant="secondary">Cleared {routes.cleared}</Badge> : null}
              {routes.unknownOrderNos.length > 0 ? (
                <Badge variant="warning-light">{plural(routes.unknownOrderNos.length, "stop")} we did not create</Badge>
              ) : null}
            </>
          ) : null}
        </Step>

        <Step
          n={3}
          title="Pull completions"
          help="Confirms what drivers delivered. Failed drops move to another day."
          action={
            <Button variant="outline" onClick={pullDone} disabled={pending}>
              <CheckCircle2Icon data-icon="inline-start" /> Pull completions
            </Button>
          }
        >
          {done ? (
            <>
              <Badge variant="success-light">{done.outcomes.length - failedDrops} confirmed</Badge>
              {failedDrops > 0 ? <Badge variant="destructive-light">{failedDrops} not delivered</Badge> : null}
              {done.pendingCount > 0 ? <Badge variant="info-light">{done.pendingCount} not closed yet</Badge> : null}
              {done.settled.length > 0 ? <Badge variant="secondary">{done.settled.length} already settled</Badge> : null}
            </>
          ) : null}
        </Step>

        {caravanConnected ? (
          <Step
            n={4}
            title="Send to Caravan"
            help="Sends the day's deliveries to Caravan for the drivers. Deliveries that were cancelled or moved are taken off the list."
            action={
              <Button variant="outline" onClick={sendCaravan} disabled={pending}>
                <TruckIcon data-icon="inline-start" /> Send to Caravan
              </Button>
            }
          >
            {caravan ? (
              <>
                <Badge variant="success-light">Sent {caravan.sent}</Badge>
                {caravan.removed > 0 ? <Badge variant="secondary">Removed {caravan.removed}</Badge> : null}
                {caravan.refused.length > 0 ? <Badge variant="destructive-light">Refused {caravan.refused.length}</Badge> : null}
              </>
            ) : null}
          </Step>
        ) : null}
      </div>

      {push && push.failed > 0 ? (
        <ListCard title="Stops that failed to send">
          {push.outcomes
            .filter((o) => !o.ok)
            .map((o) => (
              <ListCardRow key={o.orderNo} primary={o.customerName} secondary={o.message} />
            ))}
        </ListCard>
      ) : null}

      {caravan && caravan.refused.length > 0 ? (
        <ListCard title="Stops Caravan refused">
          {caravan.refused.map((o) => (
            <ListCardRow key={o.externalId} primary={o.externalId} secondary={o.error} />
          ))}
        </ListCard>
      ) : null}
    </div>
  );
}

function Step({ n, title, help, action, children }: { n: number; title: string; help: string; action: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border p-4">
      <div className="flex items-center gap-2">
        <span className="bg-muted text-muted-foreground flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums">
          {n}
        </span>
        <p className="text-sm font-medium">{title}</p>
      </div>
      <p className="text-muted-foreground text-xs">{help}</p>
      <div className="mt-auto flex flex-col items-start gap-2">
        {action}
        {children ? <div className="flex flex-wrap gap-1">{children}</div> : null}
      </div>
    </div>
  );
}
