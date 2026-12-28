import { FilterMenu } from "@foundry/ui/admin/filter-menu";
import { Input } from "@foundry/ui/admin/input";
import { useNavigate, useRouterState, useSearch } from "@tanstack/react-router";
import { useState } from "react";
import type { AnalyticsSearch } from "../../lib/analytics/schemas";
import { PRESETS } from "../../lib/analytics/scope";
import { PAYMENT_METHODS } from "../../lib/payments/schemas";
import type { TicketCategory } from "../../lib/tickets/categories";
import { PRIORITY_OPTIONS, STATUS_OPTIONS } from "./ticket-options";

type Option = { value: string; label: string };
const METHOD_LABEL: Record<string, string> = { stripe: "Stripe", wallet: "Wallet", cash: "Cash", bank_transfer: "Bank transfer", card_terminal: "Card terminal" };
export const methodLabel = (key: string) => METHOD_LABEL[key] ?? key;

// A date typed by hand replaces the preset. The inputs keep what is typed until it is a real day.
function DayRange({ from, to, onPick }: { from: string; to: string; onPick: (next: { from: string; to: string }) => void }) {
  const [draft, setDraft] = useState({ from, to });
  // Follows the address (a preset, back button) without remounting, which would drop the cursor mid-typing.
  const [seen, setSeen] = useState(`${from}${to}`);
  if (seen !== `${from}${to}`) {
    setSeen(`${from}${to}`);
    setDraft({ from, to });
  }
  const pick = (key: "from" | "to", value: string) => {
    setDraft({ ...draft, [key]: value });
    // A half-typed year reads as 0002.
    if (!/^20\d\d-/.test(value)) return;
    const next = { from, to, [key]: value };
    // Picked past the other end: that end follows.
    if (next.from > next.to) next[key === "from" ? "to" : "from"] = value;
    onPick(next);
  };
  return (
    <>
      <Input type="date" aria-label="From date" className="w-40" value={draft.from} onChange={(e) => pick("from", e.target.value)} />
      <Input type="date" aria-label="To date" className="w-40" value={draft.to} onChange={(e) => pick("to", e.target.value)} />
    </>
  );
}

export function FilterBar({ from, to, plans, sizes, areas, categories }: { from: string; to: string; plans: Option[]; sizes: Option[]; areas: Option[]; categories: TicketCategory[] }) {
  const search = useSearch({ strict: false }) as AnalyticsSearch;
  const tab = useRouterState({ select: (s) => s.location.pathname.split("/").pop() });
  const navigate = useNavigate();
  const set = (next: AnalyticsSearch) => void navigate({ to: ".", search: next as never, replace: true });
  const custom = !!(search.from && search.to);
  const facets = [
    { key: "range", label: "Period", options: PRESETS.map((p) => ({ ...p })) },
    ...(tab === "complaints"
      ? [
          { key: "category", label: "Category", options: categories.map((c) => ({ value: c.key, label: c.name })) },
          { key: "subcategory", label: "Sub-category", options: categories.find((c) => c.key === search.category)?.subcategories.map((c) => ({ value: c.key, label: c.name })) ?? [] },
          { key: "status", label: "Status", options: STATUS_OPTIONS },
          { key: "priority", label: "Priority", options: PRIORITY_OPTIONS },
        ]
      : []),
    { key: "plan", label: "Plan", options: plans },
    { key: "size", label: "Meal size", options: sizes },
    // Inquiries have no address, so an area means nothing on Leads.
    ...(tab === "leads" ? [] : [{ key: "area", label: "Area", options: areas }]),
    ...(tab === "revenue" ? [{ key: "method", label: "Payment method", options: PAYMENT_METHODS.map((value) => ({ value, label: methodLabel(value) })) }] : []),
  ].filter((f) => f.options.length);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <DayRange from={from} to={to} onPick={(next) => set({ ...search, range: undefined, ...next })} />
      <FilterMenu
        facets={facets}
        value={(custom ? { ...search, range: undefined } : search) as never}
        onChange={(next) => {
          const s = next as AnalyticsSearch;
          set(s.range && s.range !== search.range ? { ...s, from: undefined, to: undefined } : s);
        }}
      />
    </div>
  );
}
