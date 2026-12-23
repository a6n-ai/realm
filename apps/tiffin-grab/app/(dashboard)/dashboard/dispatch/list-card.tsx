import type { ReactNode } from "react";
import { Card, CardContent } from "@foundry/ui/card";

/** One real DataTable per page; smaller supplementary lists use this. */
export function ListCard({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <Card>
      <CardContent className="space-y-3">
        {title ? <p className="text-sm font-medium">{title}</p> : null}
        <div className="divide-y rounded-lg border">{children}</div>
      </CardContent>
    </Card>
  );
}

export function ListCardRow({
  primary,
  secondary,
  trailing,
}: {
  primary: ReactNode;
  secondary?: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 p-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{primary}</p>
        {secondary ? <p className="text-muted-foreground truncate text-xs">{secondary}</p> : null}
      </div>
      {trailing ? <div className="text-muted-foreground shrink-0 text-xs">{trailing}</div> : null}
    </div>
  );
}
