import { parseIsoDate } from "@/lib/dates/iso-date";
import { humanDate } from "@/lib/deliveries/view";

type TicketRow = { publicId: string; status: unknown; category: unknown; subject: string; createdAt: number };

// Rows are picked field by field: priority, owner and the other internal ids never reach a customer's browser.
export function shapeSupportList<T extends TicketRow>(timezone: string, rows: T[]) {
  const tickets = rows.map(({ publicId, status, category, subject, createdAt }) => ({ publicId, status, category, subject, createdAt })) as Pick<T, "publicId" | "status" | "category" | "subject" | "createdAt">[];
  return { timezone, tickets };
}

type OrderRow = { publicId: string; deploymentId: string | null; planName: string | null; mealSizeName: string | null };

/** Only an order of this customer preselects; only a real YYYY-MM-DD becomes the subject. */
export function shapeOrderOptions(orders: OrderRow[], { orderId, date }: { orderId?: string; date?: string }) {
  const options = orders.map((o) => ({ value: o.publicId, label: [o.deploymentId, o.planName, o.mealSizeName].filter(Boolean).join(" · ") }));
  const preselected = orderId && options.some((o) => o.value === orderId) ? orderId : undefined;
  const day = preselected ? parseIsoDate(date) : null;
  return { orders: options, defaultOrderId: preselected, defaultSubject: day ? `Delivery on ${humanDate(day)}` : undefined };
}

type Ticket<S, C, Sub> = { publicId: string; subject: string; status: S; category: C; subcategory: Sub; createdAt: number; rating: number | null; ratingNote: string | null };
type Message<T, A> = { publicId: string; authorType: T; body: string; createdAt: number; attachments: A };

export function shapeSupportThread<S, C, Sub, T, A, H>(ticket: Ticket<S, C, Sub>, messages: Message<T, A>[], timezone: string, hours: H) {
  const { publicId, subject, status, category, subcategory, createdAt, rating, ratingNote } = ticket;
  return {
    ticket: { publicId, subject, status, category, subcategory, createdAt, rating, ratingNote },
    messages: messages.map((m) => ({ publicId: m.publicId, authorType: m.authorType, body: m.body, createdAt: m.createdAt, attachments: m.attachments })),
    timezone,
    hours,
  };
}
