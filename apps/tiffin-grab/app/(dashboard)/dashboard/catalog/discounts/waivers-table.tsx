"use client";

import { useState } from "react";
import { InboxIcon, PencilIcon, PlusIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { Badge } from "@foundry/ui/badge";
import { TableCell } from "@foundry/ui/table";
import { DataTable } from "@/components/ds";
import { WAIVER_LABELS, WaiverDialog } from "./waiver-dialog";
import type { WaiverKind } from "@/lib/catalog/types";
import { discountStatus, type DiscountDto, type FoodCategoryOption } from "./build-rows";
import { COUPON_STATUS_LABEL } from "@/lib/coupons/status";

const COLUMNS = [
  { key: "name", label: "Name" },
  { key: "category", label: "Food category" },
  { key: "waives", label: "Waives" },
  { key: "value", label: "Waived", align: "right" as const },
  { key: "status", label: "Status" },
  { key: "manage", label: "", align: "right" as const, width: "w-px" },
];

export function WaiversTable({ waivers, strategies, categories, now }: { waivers: DiscountDto[]; strategies: { publicId: string; name: string }[]; categories: FoodCategoryOption[]; now: number }) {
  const [dialog, setDialog] = useState<{ waiver?: DiscountDto } | null>(null);
  const [filter, setFilter] = useState<WaiverKind | "all">("all");
  const categoryName = new Map(categories.map((c) => [c.key, c.name]));
  const strategyName = new Map(strategies.map((s) => [s.publicId, s.name]));
  const shown = filter === "all" ? waivers : waivers.filter((w) => w.kind === filter);

  return (
    <div className="space-y-3">
      <DataTable
        pagination="client"
        columns={COLUMNS}
        rows={shown}
        rowKey={(w) => w.publicId}
        serial={false}
        filters={
          <div className="flex flex-wrap gap-1.5">
            {(["all", ...(Object.keys(WAIVER_LABELS) as WaiverKind[])] as const).map((k) => (
              <Button key={k} size="sm" variant={filter === k ? "default" : "outline"} onClick={() => setFilter(k)}>
                {k === "all" ? "All" : WAIVER_LABELS[k]}
              </Button>
            ))}
          </div>
        }
        actions={<Button onClick={() => setDialog({})}><PlusIcon className="size-4" /> Add waiver</Button>}
        emptyIcon={InboxIcon}
        emptyMessage="No waivers yet. Waive delivery fees or cover the tax for a promo."
        renderRow={(w) => {
          const status = discountStatus(w, now);
          return (
            <>
              <TableCell className="font-medium">{w.name}</TableCell>
              <TableCell>{categoryName.get(w.foodCategory) ?? w.foodCategory}</TableCell>
              <TableCell>
                {w.kind === "waiver_strategy" ? `${strategyName.get(w.targetPublicId ?? "") ?? "Unknown strategy"} fee` : WAIVER_LABELS[w.kind as WaiverKind]}
              </TableCell>
              <TableCell numeric className="text-right tabular-nums">{w.percent}%</TableCell>
              <TableCell>
                <Badge variant={status === "active" ? "default" : "outline"} className="font-normal">{COUPON_STATUS_LABEL[status]}</Badge>
              </TableCell>
              <TableCell className="text-right">
                <Button size="sm" variant="ghost" onClick={() => setDialog({ waiver: w })}>
                  <PencilIcon className="size-3.5" /> Manage
                </Button>
              </TableCell>
            </>
          );
        }}
      />
      <WaiverDialog open={dialog != null} onOpenChange={(o) => !o && setDialog(null)} waiver={dialog?.waiver} strategies={strategies} foodCategories={categories} />
    </div>
  );
}
