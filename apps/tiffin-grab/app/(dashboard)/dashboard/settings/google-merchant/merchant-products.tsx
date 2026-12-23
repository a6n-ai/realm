"use client";
import { PackageIcon } from "lucide-react";
import { Badge } from "@foundry/ui/badge";
import { TableCell } from "@foundry/ui/table";
import { DataTable, type Column } from "@/components/ds";
import { MerchantDetails, MerchantImage, type ListingValues } from "./merchant-forms";

export type ProductRow = {
  key: string;
  name: string;
  trial: boolean;
  price: string;
  delivery: string;
  link: string;
  imageUrl: string | null;
  defaults: ListingValues;
  saved: Partial<ListingValues>;
};
type Key = "name" | "price" | "delivery" | "image" | "details";
const COLUMNS: readonly Column<Key>[] = [
  { key: "name", label: "Meal size" },
  { key: "price", label: "Price", align: "right", width: "w-24" },
  { key: "delivery", label: "Delivery", align: "right", width: "w-24" },
  { key: "image", label: "Image", width: "w-48" },
  { key: "details", label: "Listing", align: "right", width: "w-32" },
];
const controls = (r: ProductRow) => <MerchantDetails mealKey={r.key} name={r.name} defaults={r.defaults} saved={r.saved} />;

/** Every meal size on sale as one listing, paged here because there are a dozen or more. */
export function MerchantProductsTable({ rows }: { rows: ProductRow[] }) {
  return (
    <DataTable
      columns={COLUMNS}
      rows={rows}
      rowKey={(r) => r.key}
      pagination="client"
      pageSize={5}
      search={{ placeholder: "Search meal sizes", keys: ["name"] }}
      emptyIcon={PackageIcon}
      emptyMessage="No meal size is on sale. Add a meal size to a public plan in Catalog to list it."
      emptySearchMessage="No meal size matches that search."
      renderRow={(r) => (
        <>
          <TableCell className="min-w-56 whitespace-normal">
            <div className="flex flex-col gap-1">
              <span className="flex items-center gap-2 text-sm font-medium">
                {r.name}
                {r.trial ? <Badge variant="outline">Trial</Badge> : null}
              </span>
              <span className="text-muted-foreground break-all text-xs">Links to {r.link}</span>
            </div>
          </TableCell>
          <TableCell className="text-right tabular-nums">{r.price}</TableCell>
          <TableCell className="text-right tabular-nums">{r.delivery}</TableCell>
          <TableCell>
            <MerchantImage compact mealKey={r.key} name={r.name} url={r.imageUrl} />
          </TableCell>
          <TableCell className="text-right">{controls(r)}</TableCell>
        </>
      )}
      mobileCard={(r) => (
        <div className="flex flex-col gap-3 p-4">
          <div className="flex items-start justify-between gap-3">
            <span className="text-sm font-medium">{r.name}</span>
            <span className="text-sm tabular-nums">{r.price}</span>
          </div>
          <span className="text-muted-foreground text-xs">Delivery {r.delivery}</span>
          <MerchantImage mealKey={r.key} name={r.name} url={r.imageUrl} />
          {controls(r)}
        </div>
      )}
    />
  );
}
