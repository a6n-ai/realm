import { FileSearchIcon } from "lucide-react";
import { SectionCard } from "@/components/ds";
import { Badge } from "@/components/reui/badge";
import { NeedsReviewTable, type NeedsReviewTableRow } from "./needs-review-table";

export function NeedsReview({ rows }: { rows: NeedsReviewTableRow[] }) {
  return (
    <SectionCard
      title="Needs review"
      subtitle="Cancelled-but-paid money counts in revenue"
      action={rows.length > 0 ? <Badge variant="warning-light">{rows.length}</Badge> : undefined}
    >
      {rows.length === 0 ? (
        <div className="text-muted-foreground flex items-center gap-2 text-sm">
          <FileSearchIcon className="size-4" />
          Nothing to review in this range
        </div>
      ) : (
        <NeedsReviewTable rows={rows} />
      )}
    </SectionCard>
  );
}
