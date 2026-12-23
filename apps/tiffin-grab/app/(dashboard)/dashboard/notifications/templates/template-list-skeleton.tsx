import { DataTableSkeleton } from "@/components/ds";
import { TEMPLATE_COLUMNS } from "@/components/notifications/template-columns";
import { TableRowsSkeleton } from "@/components/dashboard/table-rows-skeleton";

// A Server Component: import the skeleton by name (not DataTable.Skeleton) and the columns from a plain
// module, or both resolve to client references and throw at render.
export function TemplateListSkeleton() {
  return <TableRowsSkeleton columns={TEMPLATE_COLUMNS} />;
}
