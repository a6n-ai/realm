import { CalendarCheckIcon, CalendarX2Icon, HourglassIcon, PackageIcon, WalletIcon } from "lucide-react";
import { StatCards } from "@/components/dashboard/stat-cards";
import { renewalsQuery, type RenewalsFilter } from "@/lib/renewals/filters";
import type { RenewalCountsView } from "@/lib/renewals/renewals.page-data.d1";

export function RenewalCards({ f, timezone, c }: { f: RenewalsFilter; timezone: string; c: RenewalCountsView }) {
  const type = f.type ?? "regular";
  const trial = type === "trial";
  const noun = trial ? "trials" : "plans";
  // Cards count the date range only. Ending, ended, owner and search stay off the link
  // so the list total equals the card. The customers tab lists people, so a plan card opens the plan desk.
  const href = (status: RenewalsFilter["status"]) =>
    `/dashboard/renewals${renewalsQuery({
      tab: "renewals",
      type,
      track: null,
      followUp: null,
      dateBy: f.dateBy,
      ending: null,
      ended: null,
      status,
      renewed: null,
      from: f.from,
      to: f.to,
      q: "",
    }, timezone)}`;
  return (
    <StatCards
      items={[
        { label: trial ? "Trials" : "Plans", value: c.plans, icon: PackageIcon, hint: `Running or finished ${noun} in this range`, href: href(null) },
        { label: trial ? "Converted" : "Renewed", value: c.renewed, icon: CalendarCheckIcon, hint: "Next plan paid or running", href: href("renewed") },
        ...(c.renewedNotPaid != null
          ? [{ label: "Booked, not paid", value: c.renewedNotPaid, icon: WalletIcon, hint: "Next plan unpaid or waitlisted", href: href("booked_unpaid") }]
          : []),
        { label: trial ? "Not converted" : "Not renewed", value: c.notRenewed, icon: HourglassIcon, hint: "Still running, nothing booked after", href: href("not_renewed") },
        {
          label: "Lapsed",
          value: c.lapsed,
          icon: CalendarX2Icon,
          hint: "Ended, nothing booked after",
          href: href("lapsed"),
          ...(c.lapsed > 0 ? { tone: "bad" as const } : {}),
        },
      ]}
    />
  );
}
