"use client";

import { DownloadIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import type { KitchenPackingSheet } from "@/lib/menu/kitchen-packing-sheet.service.d1";
import { writeKitchenPackingWorkbook } from "./kitchen-packing-excel";

export function LabelsExportButton({
  sheet,
  dateIso,
  category = "tiffin",
}: {
  sheet: KitchenPackingSheet;
  dateIso: string;
  category?: string;
}) {
  async function exportExcel() {
    await writeKitchenPackingWorkbook(sheet, `kitchen-packing-${category === "tiffin" ? "" : `${category}-`}${dateIso}.xlsx`);
  }

  return (
    <Button variant="outline" disabled={sheet.rows.length === 0} onClick={exportExcel}>
      <DownloadIcon data-icon="inline-start" />
      Export to Excel
    </Button>
  );
}
