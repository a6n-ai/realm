"use client";

import { useState } from "react";
import Link from "@/lib/web/link";
import { useRouter } from "@/lib/web/navigation";
import { InboxIcon, PencilIcon, PlusIcon, ExternalLinkIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { Badge } from "@foundry/ui/badge";
import { TableCell } from "@foundry/ui/table";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@foundry/ui/dropdown-menu";
import { DataTable } from "@/components/ds";
import { DiscountDialog, type DiscountDialogOptions } from "./discount-dialog";
import { COUPONS_HREF, TYPE_LABELS, type AllRow, type DiscountDto, type DiscountKind, type RowType } from "./build-rows";
import { COUPON_STATUS_LABEL } from "@/lib/coupons/status";
import { TableRowsSkeleton } from "@/components/dashboard/table-rows-skeleton";

export const ALL_DISCOUNT_COLUMNS = [
  { key: "type", label: "Type" },
  { key: "category", label: "Food category" },
  { key: "appliesTo", label: "Applies to" },
  { key: "value", label: "Value", align: "right" as const },
  { key: "status", label: "Status" },
  { key: "manage", label: "Where it lives", align: "right" as const, width: "w-px" },
];

export function AllDiscountsTable({ rows, options, moreCoupons }: { rows: AllRow[]; options: DiscountDialogOptions; moreCoupons: boolean }) {
  const router = useRouter();
  const [filter, setFilter] = useState<RowType | "all">("all");
  const [dialog, setDialog] = useState<{ discount?: DiscountDto; kind: DiscountKind } | null>(null);
  const shown = filter === "all" ? rows : rows.filter((r) => r.type === filter);

  return (
    <div className="space-y-3">
      <DataTable
        pagination="client"
        columns={ALL_DISCOUNT_COLUMNS}
        rows={shown}
        rowKey={(r) => `${r.type}:${r.id}`}
        serial={false}
        filters={
          <div className="flex flex-wrap gap-1.5">
            {(["all", "delivery", "duration", "meal_size", "coupon"] as const).map((t) => (
              <Button key={t} size="sm" variant={filter === t ? "default" : "outline"} onClick={() => setFilter(t)}>
                {t === "all" ? "All" : TYPE_LABELS[t]}
              </Button>
            ))}
          </div>
        }
        actions={
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button />}>
              <PlusIcon className="size-4" /> Add discount
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setDialog({ kind: "delivery" })}>Delivery frequency</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDialog({ kind: "duration" })}>Plan length</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDialog({ kind: "meal_size" })}>Meal size</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => router.push(COUPONS_HREF)}>Coupon</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
        emptyIcon={InboxIcon}
        emptyMessage="No discounts yet."
        renderRow={(r) => (
          <>
            <TableCell><Badge variant="secondary" className="font-normal">{r.typeLabel}</Badge></TableCell>
            <TableCell>{r.category || "—"}</TableCell>
            <TableCell className="font-medium">
              {r.appliesTo}
              {r.discount ? <span className="text-muted-foreground block text-xs font-normal">{r.discount.name}</span> : null}
            </TableCell>
            <TableCell numeric className="text-right tabular-nums">{r.value}</TableCell>
            <TableCell>
              <Badge variant={r.status === "active" ? "default" : "outline"} className="font-normal">{COUPON_STATUS_LABEL[r.status]}</Badge>
            </TableCell>
            <TableCell className="text-right">
              {r.discount ? (
                <Button size="sm" variant="ghost" onClick={() => setDialog({ discount: r.discount!, kind: r.discount!.kind as DiscountKind })}>
                  <PencilIcon className="size-3.5" /> Manage
                </Button>
              ) : (
                <Button size="sm" variant="ghost" render={<Link href={r.href!} />}><ExternalLinkIcon className="size-3.5" /> Manage</Button>
              )}
            </TableCell>
          </>
        )}
      />
      {moreCoupons ? (
        <p className="text-muted-foreground text-sm">Showing the first coupons only. <Link href={COUPONS_HREF} className="text-primary hover:underline">View all coupons</Link></p>
      ) : null}
      <DiscountDialog
        open={dialog != null}
        onOpenChange={(o) => !o && setDialog(null)}
        discount={dialog?.discount}
        prefill={dialog ? { kind: dialog.kind } : undefined}
        options={options}
      />
    </div>
  );
}

export function AllDiscountsSkeleton() {
  return <TableRowsSkeleton columns={ALL_DISCOUNT_COLUMNS} />;
}
