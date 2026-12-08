import type { FacetDef } from "@foundry/design-system";
import { eventLabel } from "@relay/engine/ui/template-status";
import { NOTIFICATION_EVENTS } from "./events";

// The notification tables' filter bars. Browser-safe: no database import here.
export const CAMPAIGNS_SPEC: FacetDef[] = [
  { kind: "search", fields: ["name"] },
  {
    kind: "pills",
    field: "status",
    label: "Status",
    options: [
      { value: "draft", label: "Draft" },
      { value: "scheduled", label: "Scheduled" },
      { value: "sending", label: "Sending" },
      { value: "sent", label: "Sent" },
      { value: "completed", label: "Completed" },
      { value: "paused", label: "Paused" },
      { value: "cancelled", label: "Cancelled" },
    ],
  },
  { kind: "dateRange", field: "createdAt", label: "Created" },
];

export const CONTACT_LISTS_SPEC: FacetDef[] = [
  { kind: "search", fields: ["name"] },
  {
    kind: "pills",
    field: "consentSource",
    label: "Consent",
    options: [
      { value: "purchase", label: "Purchase" },
      { value: "express_optin", label: "Express opt-in" },
      { value: "event_signup", label: "Event signup" },
      { value: "import_other", label: "Other" },
    ],
  },
  { kind: "dateRange", field: "createdAt", label: "Created" },
];

const STATUS_OPTIONS = [
  { value: "pending", label: "Pending" },
  { value: "processing", label: "Processing" },
  { value: "sent", label: "Sent" },
  { value: "failed", label: "Failed" },
] as const;

const CHANNEL_OPTIONS = [
  { value: "email", label: "Email" },
  { value: "in_app", label: "In-app" },
  { value: "sms", label: "SMS" },
  { value: "whatsapp", label: "WhatsApp" },
] as const;

// Labels match eventLabel() so chips read like the Event column.
const EVENT_OPTIONS = NOTIFICATION_EVENTS.map((value) => ({ value, label: eventLabel(value) }));

export const LOGS_SPEC: FacetDef[] = [
  { kind: "pills", field: "status", label: "Status", options: [...STATUS_OPTIONS] },
  { kind: "select", field: "channel", label: "Channel", options: [...CHANNEL_OPTIONS] },
  { kind: "select", field: "event", label: "Event", options: EVENT_OPTIONS },
  { kind: "dateRange", field: "createdAt", label: "Time" },
  // "email" is the linked user's address; "recipientEmail" is the literal
  // address on the outbox row — a campaign/imported-contact send has no user
  // row at all, so only the latter is set. Both are searched so this box
  // finds a recipient regardless of which kind of send it was.
  { kind: "search", fields: ["email", "recipientEmail", "lastError", "providerMessageId"] },
];

export const SUPPRESSED_SPEC: FacetDef[] = [
  {
    kind: "select",
    field: "scope",
    label: "Scope",
    options: [
      { value: "all", label: "All (bounce/complaint)" },
      { value: "marketing", label: "Marketing only (unsubscribe)" },
    ],
  },
  {
    kind: "select",
    field: "reason",
    label: "Reason",
    options: [
      { value: "bounce", label: "Bounce" },
      { value: "complaint", label: "Complaint" },
      { value: "unsubscribe", label: "Unsubscribe" },
      { value: "manual", label: "Manual" },
    ],
  },
  {
    kind: "select",
    field: "source",
    label: "Source",
    options: [
      { value: "link", label: "Unsubscribe link" },
      { value: "one-click", label: "Mail client button" },
      { value: "admin", label: "Added by staff" },
      { value: "ses", label: "Amazon SES" },
    ],
  },
  { kind: "dateRange", field: "createdAt", label: "Time" },
  { kind: "search", fields: ["address"] },
];
