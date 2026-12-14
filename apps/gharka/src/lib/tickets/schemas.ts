import { z } from "zod";

// TiffinGrab's ticket statuses and priorities, with its labels. The categories below are the built-in
// list; each organisation edits its own in Settings > Support (lib/tickets/categories.ts).
export const STATUSES = ["open", "in_progress", "waiting_on_customer", "resolved", "closed"] as const;
export type Status = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<Status, string> = {
  open: "Open",
  in_progress: "In progress",
  waiting_on_customer: "Waiting on customer",
  resolved: "Resolved",
  closed: "Closed",
};
export const isDone = (s: Status) => s === "resolved" || s === "closed";

export const PRIORITIES = ["urgent", "high", "normal", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABEL: Record<Priority, string> = { low: "Low", normal: "Medium", high: "High", urgent: "Critical" };

export const CATEGORIES = ["food_meal", "delivery", "plan_subscription", "billing", "order", "packaging", "account_website", "feedback", "general"] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<Category, string> = {
  food_meal: "Food & Meal",
  delivery: "Delivery",
  plan_subscription: "Plan / Subscription",
  billing: "Billing & Payment",
  order: "Order",
  packaging: "Packaging",
  account_website: "Account / Website",
  feedback: "Feedback & Suggestions",
  general: "Other",
};

export const SUBCATEGORIES: Record<Category, Record<string, string>> = {
  food_meal: { food_quality: "Food quality", food_quantity: "Food quantity", missing_item: "Missing item", wrong_meal: "Wrong meal", dietary_preference: "Dietary preference", food_feedback: "Food feedback" },
  delivery: { not_delivered: "Tiffin not delivered", late_delivery: "Late delivery", wrong_location: "Wrong location", wrong_date: "Wrong date", delivery_instructions: "Delivery instructions", tracking: "Tracking", delivery_experience: "Delivery experience" },
  plan_subscription: { pause: "Pause", resume: "Resume", skip: "Skip", change_plan: "Change plan", meal_preference: "Meal preference", extend: "Extend", cancel: "Cancel", renewal: "Renewal" },
  billing: { payment_failed: "Payment failed", incorrect_charge: "Incorrect charge", duplicate_charge: "Duplicate charge", refund: "Refund", coupon_discount: "Coupon / discount", invoice: "Invoice", renewal_charge: "Renewal charge" },
  order: { wrong_order: "Wrong order", modification: "Modification", cancellation: "Cancellation", order_missing: "Order missing", incorrect_order_details: "Incorrect order details" },
  packaging: { leaking: "Leaking", damaged: "Damaged", food_spilled: "Food spilled", container_issue: "Container issue", packaging_quality: "Packaging quality" },
  account_website: { login_signup: "Login / signup", address: "Address", place_order: "Place order", website_error: "Website error", payment_page: "Payment page", order_not_showing: "Order not showing", other_technical: "Other technical issue" },
  feedback: { food_suggestion: "Food suggestion", menu_suggestion: "Menu suggestion", delivery_suggestion: "Delivery suggestion", feature_request: "Feature request", compliment: "Compliment", general_feedback: "General feedback" },
  general: { something_else: "Something else" },
};

export const TICKET_TABS = ["open", "waiting", "resolved", "all"] as const;
export type TicketTab = (typeof TICKET_TABS)[number];

// reply is emailed to the customer, note is staff only, customer is what the customer said, typed in by staff.
export const MESSAGE_KINDS = ["reply", "note", "customer"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

const id = z.string().min(1).max(40);
const body = z.string().trim().min(1).max(4000);

export const ticketListSchema = z.object({
  tab: z.enum(TICKET_TABS).default("open"),
  q: z.string().trim().max(100).optional(),
  priority: z.enum(PRIORITIES).optional().catch(undefined),
  category: z.string().trim().min(1).max(40).optional().catch(undefined),
  page: z.coerce.number().int().min(1).default(1),
});
export type TicketListInput = z.output<typeof ticketListSchema>;

export const ticketIdSchema = z.object({ id });

export const createTicketSchema = z
  .object({
    customerId: id,
    orderId: id.optional(),
    // It goes into a mail subject, which cannot hold a line break.
    subject: z.string().transform((s) => s.replace(/\s+/g, " ").trim()).pipe(z.string().min(1).max(160)),
    category: z.string().trim().min(1).max(40),
    subcategory: z.string().max(40),
    priority: z.enum(PRIORITIES).default("normal"),
    body,
  });
export type CreateTicketInput = z.output<typeof createTicketSchema>;

export const messageSchema = z.object({ id, kind: z.enum(MESSAGE_KINDS), body });
export type MessageInput = z.output<typeof messageSchema>;

export const updateTicketSchema = z.object({ id, status: z.enum(STATUSES).optional(), priority: z.enum(PRIORITIES).optional(), ownerId: id.nullable().optional() });
export type UpdateTicketInput = z.output<typeof updateTicketSchema>;

export const rateTicketSchema = z.object({ id, rating: z.number().int().min(1).max(5), note: z.string().trim().max(500).optional() });
export type RateTicketInput = z.output<typeof rateTicketSchema>;

// What a signed-in customer may send: no priority or owner, those are staff's to set.
export const openTicketSchema = z.object({
  orderId: id.optional(),
  subject: z.string().transform((s) => s.replace(/\s+/g, " ").trim()).pipe(z.string().min(1).max(160)),
  category: z.string().trim().min(1).max(40),
  subcategory: z.string().max(40).optional(),
  body,
});
export type OpenTicketInput = z.output<typeof openTicketSchema>;

// What the composer posts as FormData. The body may be empty when images carry the message.
// Multipart sends line breaks as CRLF.
const formBody = z.string().transform((s) => s.replace(/\r\n/g, "\n").trim()).pipe(z.string().max(4000));
// An empty field counts as not sent, except the body.
// Anything that is not a FormData reaches the object schema as undefined and fails it.
const fromForm = <T extends z.ZodType>(schema: T) =>
  z.preprocess((f) => (f instanceof FormData ? { body: "", ...Object.fromEntries([...f.entries()].filter(([, v]) => v !== "")) } : undefined), schema);

// The id names the R2 folder before the ticket is looked up, so no slashes or dots.
export const ticketFormSchema = fromForm(z.object({ id: z.string().regex(/^[\w-]{1,40}$/).optional(), kind: z.enum(MESSAGE_KINDS).optional(), body: formBody }));
export const openTicketFormSchema = fromForm(
  // Which category and subcategory pairs are allowed is per organisation, so openTicket checks them.
  z.object({ ...openTicketSchema.shape, body: formBody }),
);

const categoryKey = z.string().trim().min(1).max(40);
export const saveTicketCategorySchema = z.object({
  // Set when saving a subcategory: the category it sits under.
  parentKey: categoryKey.optional(),
  // Absent for a new one: the key is then made from the name.
  key: categoryKey.optional(),
  name: z.string().trim().min(1).max(60),
  active: z.boolean().default(true),
});
export type SaveTicketCategoryInput = z.infer<typeof saveTicketCategorySchema>;
