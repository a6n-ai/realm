import type { Permission } from "../auth/permissions";

/** Each tab needs analytics:read and the permissions of the data it shows. */
export const TABS = [
  { key: "overview", label: "Overview", needs: ["payment:read", "order:read", "customer:read", "ticket:read", "kitchen:read"] },
  { key: "leads", label: "Leads", needs: ["inquiry:read", "order:read"] },
  { key: "revenue", label: "Revenue", needs: ["payment:read"] },
  { key: "profitability", label: "Profitability", needs: ["payment:read", "order:read", "kitchen:read"] },
  { key: "products", label: "Products & Menu", needs: ["order:read"] },
  { key: "customers", label: "Customers", needs: ["customer:read", "order:read"] },
  { key: "operations", label: "Operations", needs: ["order:read"] },
  { key: "complaints", label: "Complaints", needs: ["ticket:read"] },
  { key: "employees", label: "Employees", needs: ["payment:read", "order:read"] },
] as const satisfies readonly { key: string; label: string; needs: readonly Permission[] }[];

export type TabKey = (typeof TABS)[number]["key"];

export function canSeeTab(permissions: readonly Permission[], key: TabKey): boolean {
  const tab = TABS.find((t) => t.key === key)!;
  return permissions.includes("analytics:read") && tab.needs.every((p) => permissions.includes(p));
}

export const allowedTabs = (permissions: readonly Permission[]): TabKey[] => TABS.filter((t) => canSeeTab(permissions, t.key)).map((t) => t.key);
