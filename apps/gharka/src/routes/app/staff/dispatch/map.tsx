import { PageLoading } from "@foundry/navigation/page-loading";
import { Button, ButtonLink } from "@foundry/ui/admin/button";
import { DeniedState, ErrorState } from "@foundry/ui/admin/error-state";
import { Panel } from "@foundry/ui/admin/panel";
import { ResourceTable } from "@foundry/ui/admin/resource-table";
import { ConsoleLink } from "@foundry/ui/admin/router";
import { showError, toast } from "@foundry/ui/admin/toast";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { MapPinIcon, XIcon } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { NO_PIN, type Pin, pinsOf } from "../../../../components/dispatch/map-pins";
import { DateNav } from "../../../../components/kitchen/date-nav";
import { LINK } from "../../../../components/link-class";
import { ListToolbar } from "../../../../components/page/list-toolbar";
import { filterRows, listSearch } from "../../../../components/page/paging";
import { StatCards } from "../../../../components/page/stat";
import { PageHeader } from "../../../../components/shell/page-header";
import { dayMapFn, sendDayFn } from "../../../../lib/caravan/caravan.fns";
import type { DayMap, MapStop } from "../../../../lib/caravan/day-map";
import { errorText } from "../../../../lib/error-copy";
import { kitchenSearch } from "../../../../lib/kitchen/schemas";
import { fromIso } from "../../../../lib/plan-builder";

const StopMap = lazy(() => import("../../../../components/dispatch/stop-map").then((m) => ({ default: m.StopMap })));

const CRUMBS = [{ label: "Dispatch" }, { label: "Delivery map" }];
const CARAVAN = "/app/staff/settings/integrations/caravan";

export const Route = createFileRoute("/app/staff/dispatch/map")({
  validateSearch: (s: Record<string, unknown>) => ({ ...kitchenSearch.parse(s), ...listSearch(s, "area") }),
  // Only the day is loaded; search and the area filter work on it in the browser.
  loaderDeps: ({ search }) => ({ date: search.date }),
  loader: ({ deps }) => dayMapFn({ data: deps }),
  pendingComponent: () => (
    <>
      <PageHeader crumbs={CRUMBS} />
      <PageLoading layout="list" className="px-4 pb-4" />
    </>
  ),
  errorComponent: ({ error }) => {
    const router = useRouter();
    return <ErrorState error={error} errorText={errorText} onRetry={() => void router.invalidate()} />;
  },
  component: MapPage,
});

type Day = DayMap & { canSend: boolean; canConnect: boolean };
const fullDay = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const areaOf = (s: MapStop) => [s.area?.trim(), s.emirate].filter(Boolean).join(", ");

function MapPage() {
  const day = Route.useLoaderData();
  return day ? (
    <DeliveryMap key={day.date} day={day} />
  ) : (
    <>
      <PageHeader crumbs={CRUMBS} />
      <DeniedState />
    </>
  );
}

const POLL_MS = 4_000;
const POLLS = 15;

/** Lookups finish a little after sending, so the page looks again while any is running, for a minute at most. */
function usePolling(waiting: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!waiting) return;
    let left = POLLS;
    const timer = setInterval(() => {
      if (left-- <= 0) return clearInterval(timer);
      if (!document.hidden) void router.invalidate();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, router]);
}

function DeliveryMap({ day }: { day: Day }) {
  const router = useRouter();
  const search = Route.useSearch();
  const [selected, setSelected] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const count = (...pins: string[]) => day.stops.filter((s) => pins.includes(s.pin)).length;
  usePolling(count("pending") > 0);

  const areas = [...new Set(day.stops.map(areaOf).filter(Boolean))].sort();
  const shown = filterRows(day.stops, search, (s) => [s.customerName, s.orderId, s.phone, s.address, s.planName], { area: (s, v) => areaOf(s) === v });
  const pins = pinsOf(shown);
  const open = pins.find((p) => p.key === selected);
  const missing = shown.filter((s) => !s.point);

  async function send() {
    setSending(true);
    try {
      const res = await sendDayFn({ data: { date: day.date } });
      if (!res.ok) return showError(errorText(new Error(res.code)));
      if (res.refused) showError(`Caravan refused ${res.refused} of ${res.sent + res.refused} addresses`);
      else toast.success(`${res.sent} ${res.sent === 1 ? "address" : "addresses"} sent to Caravan`);
      await router.invalidate();
    } catch (err) {
      showError(errorText(err));
    } finally {
      setSending(false);
    }
  }

  const unsent = count("unsent");
  const note = day.problem ? errorText(new Error(day.problem)) : unsent ? `${unsent} ${unsent === 1 ? "address has" : "addresses have"} not been looked up yet.` : null;
  const canFind = day.canSend && !day.problem && day.stops.length > 0;
  const findButton = (variant: "default" | "secondary") => (
    <Button variant={variant} disabled={sending} onClick={() => void send()}>
      {sending ? "Sending…" : "Find addresses"}
    </Button>
  );
  return (
    <>
      <PageHeader
        crumbs={CRUMBS}
        actions={
          canFind ? findButton(unsent ? "default" : "secondary") : null
        }
      />
      <div className="grid grid-cols-1 gap-4 pb-8">
        <div className="grid gap-2 px-4">
          <DateNav to="/app/staff/dispatch/map" date={day.date} step={1} noun="day" currentLabel="Today" />
          <h2 className="text-base font-semibold">{fullDay.format(fromIso(day.date))}</h2>
        </div>
        <div className="px-4">
          <StatCards
            items={[
              { label: "Stops", value: day.stops.length, hint: "deliveries going out" },
              { label: "On the map", value: count("found", "doubtful"), hint: count("pending") ? `${count("pending")} being looked up` : "address found" },
              { label: "Not certain", value: count("doubtful"), hint: "check the place in Caravan" },
              { label: "Not on the map", value: count("not_found", "unsent", "no_address", "pending"), hint: "listed under the map" },
            ]}
          />
        </div>
        {note ? (
          <div className="mx-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-sm" role="status">
            <p>{note}</p>
            {day.canConnect && (day.problem === "caravan_off" || day.problem === "caravan_key") ? (
              <ButtonLink href={CARAVAN} variant="secondary">
                Open Caravan settings
              </ButtonLink>
            ) : null}
            {canFind && unsent ? findButton("secondary") : null}
          </div>
        ) : null}
        <div className="px-4">
          <ListToolbar placeholder="Search stops" facets={[{ key: "area", label: "Area", options: areas.map((a) => ({ value: a, label: a })) }]} />
        </div>
        <Panel>
          <div className="relative isolate h-[65vh] min-h-96 bg-muted">
            <Suspense fallback={<div role="status" aria-label="Loading the map" className="size-full animate-pulse motion-reduce:animate-none" />}>
              <StopMap pins={pins} selected={selected} onSelect={setSelected} />
            </Suspense>
            {open ? <PinCard pin={open} onClose={() => setSelected(null)} /> : null}
          </div>
        </Panel>
        {missing.length ? (
          <section aria-label="Not on the map" className="grid grid-cols-1 gap-2">
            <h3 className="px-4 text-sm font-medium">
              Not on the map <span className="text-muted-foreground">· {missing.length}</span>
            </h3>
            <Panel>
              <ResourceTable
                label="Stops not on the map"
                rows={missing}
                rowKey={(s) => s.deliveryId}
                empty="Every stop is on the map."
                columns={[
                  { header: "Customer", kind: "name", cell: (s) => <OrderLink stop={s} /> },
                  { header: "Address", cell: (s) => <span className="block min-w-40 whitespace-pre-line">{s.address ?? "None"}</span> },
                  { header: "Why", cell: (s) => NO_PIN[s.pin] },
                ]}
              />
            </Panel>
          </section>
        ) : null}
      </div>
    </>
  );
}

const OrderLink = ({ stop }: { stop: MapStop }) => (
  <ConsoleLink to={`/app/staff/orders/${stop.orderId}`} className={LINK}>
    {stop.customerName}
  </ConsoleLink>
);

function PinCard({ pin, onClose }: { pin: Pin; onClose: () => void }) {
  return (
    <section aria-label="Deliveries at this pin" className="absolute top-3 left-3 z-20 grid max-h-[calc(100%-1.5rem)] w-72 max-w-[calc(100%-4.5rem)] gap-3 overflow-y-auto rounded-xl border bg-card p-4 text-sm shadow-lg">
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-2 font-medium">
          <MapPinIcon className="size-4 text-muted-foreground" aria-hidden />
          {pin.stops.length} {pin.stops.length === 1 ? "delivery" : "deliveries"}
        </p>
        <Button variant="tertiary" size="small" aria-label="Close" onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      {pin.doubtful ? <p className="text-xs text-muted-foreground">Caravan is not certain this is the right place.</p> : null}
      <ul className="grid gap-3">
        {pin.stops.map((s) => (
          <li key={s.deliveryId} className="grid gap-0.5 border-t pt-3">
            <OrderLink stop={s} />
            <span>{s.address}</span>
            <span className="text-xs text-muted-foreground tabular-nums">{[s.deliverySlot?.replace("-", " – "), s.planName, s.phone].filter(Boolean).join(" · ")}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
