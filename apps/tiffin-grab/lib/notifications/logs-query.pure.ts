import { DAY_MS } from "@foundry/commons/util/dates";
import type { Condition } from "@foundry/commons/model/condition";
import { pageOffset, type PageState } from "@foundry/design-system/filters/parse-filter-state";
import type { SortState } from "@foundry/design-system/list-sort";
import { suppressionKind } from "@relay/engine";
import type { RelayBlock, RelayBlockQuery, RelayBlockReason, RelayBlockSource, RelayStream } from "@/lib/relay/client";

export type LogSortColumn = "time" | "event" | "channel" | "recipient" | "status";
export type SuppressedSortColumn = "time" | "address" | "scope" | "reason";

export interface NotificationLogRow {
  publicId: string;
  event: string | null;
  channel: string;
  status: string;
  attempts: number;
  providerMessageId: string | null;
  lastError: string | null;
  createdAt: number;
  email: string | null;
  recipientEmail: string | null;
  deliveredAt: number | null;
  openedAt: number | null;
  clickedAt: number | null;
  bouncedAt: number | null;
  complainedAt: number | null;
  delayedAt: number | null;
  rejectedAt: number | null;
  renderFailedAt: number | null;
}

export interface SuppressedAddressRow {
  publicId: string;
  address: string;
  channel: string;
  scope: string;
  reason: string;
  createdAt: number;
  source: string | null;
  campaignPublicId: string | null;
  campaignName: string | null;
  /** Staff may clear it: a bounce or a staff block, never a complaint or a recipient's own opt-out. */
  clearable: boolean;
}

/** The kind staff may clear, or null. An unrecognised reason is never clearable. */
export function clearableKind(reason: string): "bounce" | "manual" | null {
  const kind = suppressionKind(reason);
  return kind === "bounce" || kind === "manual" ? kind : null;
}

export function toBlockQuery(condition: Condition | undefined, page: PageState, sort: SortState<SuppressedSortColumn>): RelayBlockQuery {
  const query: RelayBlockQuery = {
    sort: sort.column === "scope" ? "stream" : sort.column,
    dir: sort.dir,
    offset: pageOffset(page.page, page.size),
    limit: page.size,
  };
  const words: string[] = [];
  const visit = (c: Condition) => {
    if (c.type === "complex") return c.conditions.forEach(visit);
    if (c.field === "scope") query.streams = [c.value as RelayStream | "all"];
    else if (c.field === "reason") query.reasons = [c.value as RelayBlockReason];
    else if (c.field === "source") query.sources = [c.value as RelayBlockSource];
    // parseFilterState wraps each search word in %.
    else if (c.field === "address") words.push(String(c.value).slice(1, -1));
    else if (c.operator === "between") [query.from, query.to] = c.value as [number, number];
    else if (c.operator === "gte") query.from = c.value as number;
    else query.to = c.value as number;
  };
  if (condition) visit(condition);
  // shortcut: Relay matches one substring, so a multi-word search finds nothing; addresses hold no spaces.
  if (words.length) query.search = words.join(" ");
  return query;
}

export const relayRow = (b: RelayBlock): SuppressedAddressRow => ({
  publicId: `${b.email}|${b.reason}`,
  address: b.email,
  channel: "email",
  scope: b.stream ?? "all",
  reason: b.reason,
  createdAt: b.createdAt,
  source: b.source,
  campaignPublicId: b.campaignRef,
  campaignName: b.campaignName,
  clearable: clearableKind(b.reason) !== null,
});

const zero = () => ({ unsubscribe: 0, bounce: 0, complaint: 0, manual: 0 });

/**
 * Counts for the Unsubscribed tab's summary row. Reasons are free text
 * ("SES hard bounce", "sms STOP keyword"), so they go through relay's classifier.
 * Month boundaries are UTC — a summary, not a ledger.
 */
export function summarizeSuppressions(rows: { reason: string; createdAt: number }[], now: number) {
  const out = { total: zero(), last30: zero(), thisMonth: zero() };
  const d = new Date(now);
  const monthStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  for (const r of rows) {
    const kind = suppressionKind(r.reason);
    const reason = kind === "other" ? "manual" : kind;
    out.total[reason] += 1;
    if (r.createdAt >= now - 30 * DAY_MS) out.last30[reason] += 1;
    if (r.createdAt >= monthStart) out.thisMonth[reason] += 1;
  }
  return out;
}
