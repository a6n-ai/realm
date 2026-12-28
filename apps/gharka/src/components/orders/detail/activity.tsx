import { Input } from "@foundry/ui/admin/input";
import { LoadMoreButton } from "@foundry/ui/admin/load-more-button";
import { toast } from "@foundry/ui/admin/toast";
import { useEffect, useState } from "react";
import { errorText } from "../../../lib/error-copy";
import { activityFn } from "../../../lib/orders/orders.fns";
import { PAYMENT_ACTIVITY } from "../../../lib/orders/schemas";
import type { ActivityRow, ActorKind } from "../../../lib/orders/service";
import { formatAed } from "../../../lib/plan-builder";
import { Choice } from "../../customers/forms";
import { methodLabel } from "../../payments/format";
import { shortDate } from "../format";
import { Card, type OrderData } from "./parts";

const TYPES: Record<string, { name: string; line: (a: ActivityRow) => string }> = {
  created: { name: "Order created", line: (a) => `Order created: ${a.data?.days} days from ${shortDate(String(a.data?.start ?? ""))}` },
  started: { name: "Order started", line: (a) => `Order started: first delivery ${shortDate(String(a.data?.start ?? ""))}` },
  start_changed: { name: "Start date", line: (a) => `Start date: ${shortDate(String(a.data?.from ?? ""))} to ${shortDate(String(a.data?.to ?? ""))}` },
  paused: { name: "Paused", line: (a) => `Paused ${shortDate(String(a.data?.date ?? ""))}, added ${shortDate(String(a.data?.makeup ?? ""))}` },
  resumed: { name: "Resumed", line: (a) => `Resumed ${shortDate(String(a.data?.date ?? ""))}` },
  meal: { name: "Dish choice", line: (a) => `${a.data?.meal} on ${shortDate(String(a.data?.date ?? ""))}: ${a.data?.dish}` },
  slot_changed: { name: "Delivery time", line: (a) => `Delivery time: ${a.data?.from ?? "no slot"} to ${a.data?.to ?? "no slot"}` },
  address_changed: { name: "Address", line: (a) => (a.data && "to" in a.data ? `Delivery address: ${a.data.from ?? "none"} to ${a.data.to ?? "none"}` : "Delivery address changed") },
  notes_changed: { name: "Notes", line: () => "Order notes changed" },
  day_address_changed: { name: "One-day address", line: (a) => `${shortDate(String(a.data?.date ?? ""))} ${a.data && "to" in a.data ? `goes to ${a.data.to ?? "the order's address"}` : "had its address changed"}` },
  payment_reminder: { name: "Payment reminder", line: () => "Payment reminder sent" },
  lookout_on:{ name: "Look out for", line: (a) => `Flagged to look out for${a.data?.note ? `: ${a.data.note}` : ""}` },
  lookout_off: { name: "Flag removed", line: () => "Look out for flag removed" },
  owner_changed: { name: "Owner", line: (a) => `Owner: ${a.data?.from ?? "none"} to ${a.data?.to ?? "none"}` },
  cancelled: { name: "Cancelled", line: () => "Order cancelled" },
  holiday: { name: "Kitchen closed", line: (a) => `Kitchen closed ${shortDate(String(a.data?.date ?? ""))}, added ${shortDate(String(a.data?.makeup ?? ""))}` },
  holiday_removed: { name: "Holiday removed", line: (a) => `Holiday removed, ${shortDate(String(a.data?.date ?? ""))} is back on` },
  payment: { name: "Payment", line: (a) => `${methodLabel(String(a.data?.method ?? ""))} payment of ${formatAed(Number(a.data?.amount ?? 0) / 100)}` },
  payment_link: { name: "Payment link", line: (a) => `Stripe link sent for ${formatAed(Number(a.data?.amount ?? 0) / 100)}` },
  payment_cancelled: { name: "Payment link cancelled", line: () => "Payment link cancelled" },
  reference_changed: { name: "Payment reference", line: (a) => `Payment reference: ${a.data?.reference ?? "removed"}` },
  refund: { name: "Refund", line: (a) => `Refunded ${formatAed(Number(a.data?.amount ?? 0) / 100)}${a.data?.note ? `: ${a.data.note}` : ""}` },
  stripe_refund: { name: "Stripe refund", line: (a) => `Stripe shows ${formatAed(Number(a.data?.refunded ?? 0) / 100)} refunded` },
  dispute: { name: "Card dispute", line: (a) => `Card dispute opened for ${formatAed(Number(a.data?.amount ?? 0) / 100)}` },
};

const ALL = "all";
const KINDS: { value: ActorKind | typeof ALL; label: string }[] = [
  { value: ALL, label: "Anyone" },
  { value: "staff", label: "Staff" },
  { value: "customer", label: "Customer" },
  { value: "system", label: "System" },
];

export function Activity({ data }: { data: OrderData }) {
  const o = data.order;
  const [type, setType] = useState(ALL);
  const [by, setBy] = useState<ActorKind | typeof ALL>(ALL);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState<{ rows: ActivityRow[]; next: string | null } | null>({ rows: o.activity, next: o.activityNext });
  const [loading, setLoading] = useState(false);
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  // One read per pause in typing, not one per letter.
  useEffect(() => {
    const t = setTimeout(() => setQ(typed.trim()), 300);
    return () => clearTimeout(t);
  }, [typed]);
  const filtered = q !== "" || type !== ALL || by !== ALL || from !== "" || to !== "";
  const query = { id: o.id, q: q || undefined, type: type === ALL ? undefined : type, by: by === ALL ? undefined : by, from: from || undefined, to: to || undefined };

  useEffect(() => {
    if (!filtered) return setPage({ rows: o.activity, next: o.activityNext });
    let stale = false;
    setPage(null);
    activityFn({ data: query }).then(
      (res) => !stale && setPage(res ?? { rows: [], next: null }),
      (err) => {
        if (stale) return;
        setPage({ rows: [], next: null });
        toast.error(errorText(err));
      },
    );
    return () => {
      stale = true;
    };
  }, [o, q, type, by, from, to]);

  async function older() {
    if (!page?.next) return;
    setLoading(true);
    try {
      const res = await activityFn({ data: { ...query, cursor: page.next } });
      if (res) setPage({ rows: [...page.rows, ...res.rows], next: res.next });
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setLoading(false);
    }
  }

  const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: data.timeZone });
  const time = new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", timeZone: data.timeZone });
  const days: { label: string; rows: ActivityRow[] }[] = [];
  for (const a of page?.rows ?? []) {
    const label = day.format(a.createdAt);
    if (days.at(-1)?.label !== label) days.push({ label, rows: [] });
    days.at(-1)!.rows.push(a);
  }

  return (
    <Card title="Activity">
      <Input type="search" aria-label="Search activity" placeholder="Search activity" value={typed} onChange={(e) => setTyped(e.target.value)} />
      <div className="grid gap-2 sm:grid-cols-4">
        <Choice id="act-type" value={type} onChange={setType} placeholder="All changes" options={[{ value: ALL, label: "All changes" }, ...Object.entries(TYPES).filter(([key]) => data.pay || !PAYMENT_ACTIVITY.includes(key)).map(([value, t]) => ({ value, label: t.name }))]} />
        <Choice id="act-by" value={by} onChange={setBy} placeholder="Anyone" options={KINDS} />
        <Input type="date" aria-label="From date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input type="date" aria-label="To date" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      {page === null ? (
        <p className="text-sm text-muted-foreground" role="status">
          Loading activity…
        </p>
      ) : !days.length ? (
        <p className="text-sm text-muted-foreground">{filtered ? "Nothing matches these filters." : "No activity yet."}</p>
      ) : (
        days.map((d) => (
          <section key={d.label} className="grid gap-2">
            <h3 className="text-xs font-medium text-muted-foreground">{d.label}</h3>
            <ol className="grid gap-2 border-l pl-3">
              {d.rows.map((a) => (
                <li key={a.id} className="grid text-sm">
                  <span>{TYPES[a.type]?.line(a) ?? a.type}</span>
                  <span className="text-xs text-muted-foreground">
                    {time.format(a.createdAt)} · {a.actorName ?? "System"}
                    {a.actorKind === "system" ? "" : ` · ${a.actorKind === "staff" ? "Staff" : "Customer"}`}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        ))
      )}
      {page?.next ? (
        <LoadMoreButton loading={loading} onClick={() => void older()}>
          Show older
        </LoadMoreButton>
      ) : null}
    </Card>
  );
}
