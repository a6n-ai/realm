import type { Column } from "@/components/ds";

// Not in template-list.tsx: it is "use client", and the server skeleton iterating a client reference would throw.
export type TemplateSortColumn = "event" | "channels" | "updated";

export const TEMPLATE_COLUMNS: readonly Column<TemplateSortColumn | "type" | "actions">[] = [
  { key: "event", label: "Event", sortable: true },
  { key: "type", label: "Type" },
  { key: "channels", label: "Channels", sortable: true },
  { key: "updated", label: "Updated", sortable: true, align: "right" },
  { key: "actions", label: "Actions", align: "right", width: "w-16" },
];
