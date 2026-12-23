import { cn } from "@foundry/ui/cn";
import { CalendarDays, CreditCard, type LucideIcon, MessageCircle, MessageCircleHeart, Package, Truck, UtensilsCrossed } from "lucide-react";
import type { MyTicket } from "../../../lib/tickets/customer";
import type { Category } from "../../../lib/tickets/schemas";
import type { Tint } from "../icon-tile";

export const TOPICS: { category: Category; title: string; Icon: LucideIcon; tint: Tint }[] = [
  { category: "delivery", title: "Delivery", Icon: Truck, tint: "orange" },
  { category: "food_meal", title: "Food", Icon: UtensilsCrossed, tint: "amber" },
  { category: "plan_subscription", title: "Plan", Icon: CalendarDays, tint: "green" },
  { category: "billing", title: "Billing", Icon: CreditCard, tint: "plum" },
  { category: "packaging", title: "Packaging", Icon: Package, tint: "blue" },
  { category: "feedback", title: "Feedback", Icon: MessageCircleHeart, tint: "blue" },
];

/** Categories outside the grid fall back to a gray bubble. */
export const topicFor = (category: string): { Icon: LucideIcon; tint: Tint } => TOPICS.find((t) => t.category === category) ?? { Icon: MessageCircle, tint: "gray" };

export const STATUS_TEXT: Record<MyTicket["status"], string> = { open: "We are looking", answered: "Answered, your turn", resolved: "Resolved" };
const STATUS_TINT: Record<MyTicket["status"], string> = { open: "bg-amber-tint text-amber-ink", answered: "bg-tint text-brand", resolved: "bg-muted text-muted-foreground" };

export function StatusPill({ status }: { status: MyTicket["status"] }) {
  return <span className={cn("shrink-0 rounded-full px-3 py-1 type-caption font-semibold", STATUS_TINT[status])}>{STATUS_TEXT[status]}</span>;
}

const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "Asia/Dubai" });
const DAY = format({ day: "numeric", month: "short", year: "numeric" });
const TIME = format({ hour: "2-digit", minute: "2-digit" });
export const day = (ms: number) => DAY.format(ms);
export const time = (ms: number) => TIME.format(ms);
