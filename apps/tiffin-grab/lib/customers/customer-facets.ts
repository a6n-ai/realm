import type { FacetDef } from "@/components/ds";
import { ORDER_STATUS_PILLS } from "@/lib/orders/status-pills";

// Apart from the query builder: that reads settings, and the browser needs only these.
export const LATEST_STATUS_OPTIONS = ORDER_STATUS_PILLS.filter((p) => p.value !== "ongoing").map((p) => ({ value: p.value, label: p.label }));

export const CUSTOMER_SPEC: FacetDef[] = [
  { kind: "dateRange", field: "createdAt", label: "Joined" },
  {
    kind: "select",
    field: "planCompletesInDays",
    label: "Plan Completes In",
    options: [
      { value: "3", label: "Next 3 days" },
      { value: "4", label: "Next 4 days" },
      { value: "5", label: "Next 5 days" },
      { value: "7", label: "Next 7 days" },
      { value: "14", label: "Next 14 days" },
    ],
  },
  {
    kind: "select",
    field: "activePlan",
    label: "Active plan",
    options: [
      { value: "yes", label: "Has active plan" },
      { value: "no", label: "No active plan" },
    ],
  },
  {
    kind: "select",
    field: "customerType",
    label: "Customer type",
    options: [
      { value: "none", label: "No orders" },
      { value: "ordered", label: "Has orders (1+)" },
      { value: "new", label: "New (1 order)" },
      { value: "repeat", label: "Repeat (2+ orders)" },
    ],
  },
  { kind: "select", field: "latestStatus", label: "Latest order", options: LATEST_STATUS_OPTIONS },
  { kind: "search", fields: ["name", "phone", "email"] },
];
