import { ConsoleLink } from "@foundry/ui/admin/router";
import type { ReactNode } from "react";
import type { Stop } from "../../lib/dispatch/service";
import { counted } from "../kitchen/label-print";
import { LINK } from "../link-class";

/** `n` is the stop's number on its full route, so a filtered sheet still matches the printed one. */
export type NumberedStop = Stop & { n: number };

/** A column on screen and in the export: `text` is the plain value the sheet gets. */
export type StopColumn = {
  id: string;
  group: "Delivery" | "Kitchen";
  header: string;
  /** Needs customer:read: the server sends these empty without it, so they are not offered. */
  customer?: boolean;
  text: (s: NumberedStop) => string | number;
  cell?: (s: NumberedStop) => ReactNode;
};

const wrap = (text: string) => <span className="block min-w-40 whitespace-pre-line">{text}</span>;
const muted = (text: string) => <span className="text-muted-foreground">{text}</span>;
const slotOf = (s: Stop) => s.deliverySlot?.replace("-", " – ") ?? "";
const areaOf = (s: Stop) => [s.area?.trim(), s.emirate].filter(Boolean).join(", ");

export const STOP_COLUMNS: StopColumn[] = [
  { id: "customer", group: "Delivery", header: "Customer", customer: true, text: (s) => s.customerName ?? "", cell: (s) => <span className="font-medium">{s.customerName}</span> },
  { id: "phone", group: "Delivery", header: "Phone", customer: true, text: (s) => s.phone ?? "", cell: (s) => s.phone ?? muted("None") },
  {
    id: "order",
    group: "Delivery",
    header: "Order ID",
    text: (s) => s.orderId,
    cell: (s) => (
      <ConsoleLink to={`/app/staff/orders/${s.orderId}`} className={`${LINK} font-mono text-xs`}>
        {s.orderId}
      </ConsoleLink>
    ),
  },
  { id: "slot", group: "Delivery", header: "Delivery time", text: slotOf, cell: (s) => (s.deliverySlot ? <span className="tabular-nums">{slotOf(s)}</span> : muted("No slot")) },
  { id: "address", group: "Delivery", header: "Address", customer: true, text: (s) => s.address ?? "", cell: (s) => (s.address ? wrap(s.address) : <span className="text-warn">No address</span>) },
  { id: "area", group: "Delivery", header: "Area", text: areaOf, cell: (s) => areaOf(s) || muted("No area") },
  { id: "instructions", group: "Delivery", header: "Instructions", customer: true, text: (s) => s.instructions ?? "", cell: (s) => (s.instructions ? wrap(s.instructions) : muted("None")) },
  { id: "notes", group: "Delivery", header: "Notes", customer: true, text: (s) => s.notes ?? "", cell: (s) => (s.notes ? wrap(s.notes) : muted("None")) },
  { id: "kind", group: "Delivery", header: "Day", text: (s) => (s.makeup ? "Make-up" : "Regular") },
  { id: "plan", group: "Kitchen", header: "Meal plan", text: (s) => s.planName },
  { id: "size", group: "Kitchen", header: "Meal size", text: (s) => s.sizeName, cell: (s) => s.sizeName || muted("None") },
  { id: "types", group: "Kitchen", header: "Meal types", text: (s) => counted(s.items.map((i) => i.label)), cell: (s) => (s.items.length ? wrap(counted(s.items.map((i) => i.label))) : muted("None")) },
  {
    id: "meals",
    group: "Kitchen",
    header: "Meals",
    text: (s) => s.items.map((i) => `${i.label}: ${i.code} ${i.dish} (${i.grams} g)`).join("; "),
    cell: (s) =>
      s.items.length ? (
        <span className="grid min-w-72 gap-1 whitespace-normal">
          {s.items.map((i, k) => (
            <span key={`${i.code}-${k}`}>
              <span className="font-medium">{i.label}:</span> {i.dish} <span className="text-xs text-muted-foreground tabular-nums">{i.grams} g</span>
            </span>
          ))}
        </span>
      ) : (
        muted("No dishes yet")
      ),
  },
  { id: "codes", group: "Kitchen", header: "Dish codes", text: (s) => counted(s.items.map((i) => i.code)), cell: (s) => (s.items.length ? wrap(counted(s.items.map((i) => i.code))) : muted("None")) },
  { id: "count", group: "Kitchen", header: "Meal count", text: (s) => s.items.length, cell: (s) => <span className="tabular-nums">{s.items.length}</span> },
  { id: "dietary", group: "Kitchen", header: "Exclusions", customer: true, text: (s) => s.dietary ?? "", cell: (s) => (s.dietary ? wrap(s.dietary) : muted("None")) },
];

export const STOP_COLUMN_IDS = STOP_COLUMNS.map((c) => c.id);
export const DELIVERY_COLUMN_IDS = STOP_COLUMNS.filter((c) => c.group === "Delivery").map((c) => c.id);

/** The sheet's rows. The stop number always goes along: it is what the driver's printed route says. */
export const stopRows = (stops: NumberedStop[], columns: StopColumn[]): Record<string, string | number>[] =>
  stops.map((s) => ({ Stop: s.n, ...Object.fromEntries(columns.map((c) => [c.header, c.text(s)])) }));
