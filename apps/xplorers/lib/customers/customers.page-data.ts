import { parseFilterState } from "@foundry/design-system";
import { parseSort } from "@foundry/design-system/list-sort";
import { Role } from "@foundry/commons";
import { formatAppDay, formatAppWhen } from "@/lib/app-clock";
import { roleCan } from "@/lib/auth/guards";
import { getSession } from "@/lib/auth/session";
import type { ListSearch, PlainFacet } from "@/lib/list-search";
import { customerStats, getCustomer360, listCustomersPage, type CustomerSortColumn } from "@/lib/services/customers.service";
import { getAppClock } from "@/lib/services/app-settings.service";
import { personalizationService } from "@/lib/services/personalization.service";
import { walletService } from "@/lib/services/wallet.service";
import { notFound } from "@/lib/web/navigation";

const SORT_COLUMNS = ["name", "email", "joined", "bookings", "spent", "lastBooking"] as const satisfies readonly CustomerSortColumn[];

export const CUSTOMER_FACETS: PlainFacet[] = [
  {
    kind: "pills",
    field: "status",
    label: "Status",
    options: [
      { value: "active", label: "Active" },
      { value: "inactive", label: "Inactive" },
      { value: "suspended", label: "Suspended" },
    ],
  },
  { kind: "dateRange", field: "createdAt", label: "Joined" },
  { kind: "search", fields: ["name", "username", "email", "phone"] },
];

export async function customersPageData(sp: ListSearch) {
  const sort = parseSort(sp, SORT_COLUMNS, { column: "joined", dir: "desc" });
  const { condition, page } = parseFilterState(CUSTOMER_FACETS, sp);
  const [stats, { timezone, currency }, result] = await Promise.all([customerStats(), getAppClock(), listCustomersPage(condition, page, sort)]);
  const rows = result.items.map((r) => ({
    publicId: r.publicId,
    name: r.name,
    username: r.username,
    email: r.email,
    phone: r.phone,
    status: r.status,
    bookingCount: r.bookingCount,
    totalSpent: r.totalSpent,
    // Formatted on the server in the app timezone; formatting in the table would render twice in two zones and mismatch on hydration.
    joinedLabel: formatAppDay(Number(r.createdAt), timezone),
    lastBookingLabel: r.lastBookingAt ? formatAppDay(r.lastBookingAt, timezone) : "—",
  }));
  return { stats, rows, total: result.total, page: page.page, size: page.size, sort, spec: CUSTOMER_FACETS, currency };
}

/**
 * A viewer gets a section only with the permission its own area asks for, and a section they do not get is not queried:
 * bookings need booking:read, payments and ledger need the admin role (the Payments area is admin-only), coins need wallet:read.
 */
export async function customerPageData(id: string) {
  const session = await getSession();
  const role = session?.user.role ?? "";
  const see = {
    bookings: roleCan(role, { booking: ["read"] }),
    payments: role === Role.ADMIN,
    ledger: role === Role.ADMIN,
  };
  const canAdjust = roleCan(role, { wallet: ["update"] });
  const canReview = see.payments && roleCan(role, { studioSession: ["update"] } as never);
  const [customer, coins, { timezone, currency }, personalization] = await Promise.all([
    getCustomer360(id, see),
    roleCan(role, { wallet: ["read"] }) ? walletService.coinsForFamily(id) : null,
    getAppClock(),
    personalizationService.listAnswersForUser(id),
  ]);
  if (!customer) notFound();

  const { profile } = customer;
  return {
    profile: {
      publicId: profile.publicId,
      name: profile.name,
      username: profile.username,
      email: profile.email,
      phone: profile.phone,
      status: profile.status,
      friendCount: profile.friendCount,
      joinedLabel: formatAppDay(Number(profile.createdAt), timezone),
    },
    coins: coins ? { balance: coins.balance, held: coins.held, value: coins.value } : null,
    canAdjust,
    personalization,
    currency,
    ...(see.bookings && {
      bookings: customer.bookings.map((b) => ({
        publicId: b.publicId,
        classTitle: b.classTitle,
        occurrencePublicId: b.occurrencePublicId,
        // occursOn is a calendar date, not an instant: format it in UTC so it never shifts a day.
        dayLabel: formatAppDay(Date.parse(b.occursOn), "UTC"),
        seats: b.seats,
        status: b.status,
        total: b.total,
      })),
    }),
    ...(see.payments && {
      canReview,
      payments: customer.payments.map((p) => ({
        publicId: p.publicId,
        whenLabel: formatAppWhen(p.createdAt, timezone),
        status: p.status,
        method: p.method,
        reference: p.reference,
        amount: p.amount,
        currency: p.currency,
        bookingPublicId: p.bookingPublicId,
      })),
    }),
    ...(see.ledger && {
      ledger: customer.ledger.map((l) => ({
        publicId: l.publicId,
        whenLabel: formatAppWhen(l.createdAt, timezone),
        direction: l.direction,
        type: l.type,
        amount: l.amount,
        currency: l.currency,
        memo: l.memo,
      })),
    }),
  };
}
