import { cn } from "@foundry/ui/cn";
import { createFileRoute, Link } from "@tanstack/react-router";
import { LifeBuoyIcon } from "lucide-react";
import { ChatPane } from "@/app/(dashboard)/dashboard/tickets/[id]/chat-pane";
import Loading from "@/app/(dashboard)/dashboard/tickets/[id]/loading";
import { ReplyBox, StatusPills, TicketControls } from "@/app/(dashboard)/dashboard/tickets/[id]/ticket-controls";
import { TicketStatusBadge } from "@/app/(dashboard)/dashboard/tickets/ticket-badges";
import { OrderStatusBadge, PageHeader, PageShell, SectionCard } from "@/components/ds";
import { CustomerPresenceDot } from "@/components/support/customer-presence-dot";
import { formatEpoch } from "@/lib/format/datetime";
import { DONE_STATUSES } from "@/lib/support/ticket-status";
import { loadTicket } from "../../../lib/tickets.fns";

type Data = Awaited<ReturnType<typeof loadTicket>>;

const DONE = new Set<string>(DONE_STATUSES);

export const Route = createFileRoute("/dashboard/tickets/$id")({
  preload: false,
  loader: ({ params }) => loadTicket({ data: params.id }),
  pendingComponent: Loading,
  component: function Ticket() {
    const data = Route.useLoaderData();
    const { ticket, timezone, owner, staff, mayReassign, messages, chats } = data;
    const channel = `ticket:${ticket.publicId}`;
    const open = chats.filter((c) => !DONE.has(c.status));
    const past = chats.filter((c) => DONE.has(c.status));
    const item = (c: Data["chats"][number]) => {
      const current = c.publicId === ticket.publicId;
      return (
        <li key={c.publicId}>
          <Link
            to="/dashboard/tickets/$id"
            params={{ id: c.publicId }}
            aria-current={current ? "page" : undefined}
            className={cn("block rounded-md px-3 py-2 text-sm", current ? "bg-primary/10 ring-primary/40 ring-1" : "hover:bg-muted")}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="truncate font-medium">{c.subject}</span>
              <TicketStatusBadge status={c.status} />
            </span>
            <span className="text-muted-foreground nums block text-xs">{formatEpoch(Number(c.updatedAt), { mode: "datetime", timeZone: timezone })}</span>
          </Link>
        </li>
      );
    };
    return (
      // Keyed: another chat from the side list is this same route, and a typed reply must not follow it there.
      <PageShell key={ticket.publicId}>
        <PageHeader icon={LifeBuoyIcon} title={ticket.subject} />
        <div className="grid gap-4 lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)] lg:items-start">
          <div className="space-y-4">
            <SectionCard title="Customer">
              <Customer {...data} />
            </SectionCard>
            <SectionCard title="Ticket">
              <div className="space-y-4">
                {ticket.rating != null ? (
                  <p className="text-sm">
                    <span className="text-muted-foreground">Customer rating: </span>
                    <span className="font-medium text-amber-500" aria-label={`${ticket.rating} out of 5 stars`}>{"★".repeat(ticket.rating)}{"☆".repeat(5 - ticket.rating)}</span>
                    {ticket.ratingNote ? <span className="text-muted-foreground"> · “{ticket.ratingNote}”</span> : null}
                  </p>
                ) : null}
                <TicketControls
                  // Keyed so selects remount when server state changes underneath them.
                  key={`${ticket.status}:${ticket.priority}:${owner?.publicId ?? ""}:${ticket.category}:${ticket.subcategory ?? ""}`}
                  ticketId={ticket.publicId}
                  category={ticket.category}
                  subcategory={ticket.subcategory}
                  priority={ticket.priority}
                  ownerId={owner?.publicId ?? null}
                  ownerName={owner?.name ?? null}
                  staff={staff}
                  mayReassign={mayReassign}
                />
              </div>
            </SectionCard>
            <SectionCard title="Customer's chats">
              <div className="space-y-4">
                <div className="space-y-1">
                  <p className="text-muted-foreground px-1 text-xs font-semibold tracking-wider uppercase">Open · {open.length}</p>
                  {open.length ? <ul className="space-y-1">{open.map(item)}</ul> : <p className="text-muted-foreground px-1 text-sm">No open chats.</p>}
                </div>
                {past.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-muted-foreground px-1 text-xs font-semibold tracking-wider uppercase">Past · {past.length}</p>
                    <ul className="space-y-1">{past.map(item)}</ul>
                  </div>
                )}
              </div>
            </SectionCard>
          </div>
          <SectionCard title="Conversation">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusPills ticketId={ticket.publicId} status={ticket.status} />
                <CustomerPresenceDot channel={channel} />
              </div>
              <ChatPane timezone={timezone} messages={messages} />
              <ReplyBox ticketId={ticket.publicId} closed={ticket.status === "resolved" || ticket.status === "closed"} channel={channel} peerRole="customer" />
            </div>
          </SectionCard>
        </div>
      </PageShell>
    );
  },
});

function Customer({ ticket, seesCustomer, customer, seesOrders, order }: Data) {
  if (!seesCustomer && !seesOrders) return <p className="text-muted-foreground text-xs">You don&apos;t have access to this section.</p>;
  const address = customer ? [customer.addressLine, customer.city, customer.postalCode].filter(Boolean).join(", ") : "";
  return (
    <div className="space-y-3 text-sm">
      {seesCustomer && !customer ? <p className="text-muted-foreground text-sm">Customer not found.</p> : null}
      {customer ? (
        <div>
          <a href={`/dashboard/customers/${customer.publicId}`} className="font-semibold hover:underline">
            {customer.name ?? customer.email ?? "Customer"}
          </a>
          <dl className="text-muted-foreground mt-1 space-y-0.5">
            {customer.email ? <dd><a href={`mailto:${customer.email}`} className="hover:text-foreground hover:underline">{customer.email}</a></dd> : null}
            {customer.phone ? <dd><a href={`tel:${customer.phone}`} className="hover:text-foreground hover:underline nums">{customer.phone}</a></dd> : null}
            {address ? <dd>{address}</dd> : null}
          </dl>
        </div>
      ) : null}
      {seesOrders && (order ? (
        <a href={`/dashboard/orders/${order.publicId}`} className="hover:bg-muted block rounded-md border p-2.5">
          <span className="text-muted-foreground block text-xs font-semibold tracking-wider uppercase">{ticket.aboutOrder ? "Order on this ticket" : "Current plan"}</span>
          <span className="mt-1 flex items-center justify-between gap-2">
            <span className="truncate font-medium">{order.mealSize}</span>
            <OrderStatusBadge status={order.status} />
          </span>
          <span className="text-muted-foreground block text-xs">{[order.deploymentId, order.plan, order.startDate ? `from ${order.startDate}` : null].filter(Boolean).join(" · ")}</span>
        </a>
      ) : (
        <p className="text-muted-foreground text-xs">No live plan.</p>
      ))}
    </div>
  );
}
