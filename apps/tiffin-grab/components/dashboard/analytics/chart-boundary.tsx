"use client";

import { catchError, type ErrorInfo } from "@/lib/web/error";
import { useRouter, useSearchParams, usePathname } from "@/lib/web/navigation";
import { AlertCircleIcon, FilterXIcon, InboxIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { EmptyState } from "@/components/ds";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";

// The date range stays so "clear" does not change the window.
const KEEP = new Set(["from", "to", "range", "month", "view"]);

export function ClearFiltersButton() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const hasFacets = [...params.keys()].some((k) => !KEEP.has(k));
  if (!hasFacets) return null;
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        const next = new URLSearchParams();
        for (const [k, v] of params) if (KEEP.has(k)) next.set(k, v);
        const qs = next.toString();
        router.push(qs ? `${pathname}?${qs}` : pathname);
      }}
    >
      <FilterXIcon aria-hidden />
      Clear filters
    </Button>
  );
}

export function ChartEmpty({ message = "Nothing in this range." }: { message?: string }) {
  return <EmptyState icon={InboxIcon} message={message} action={<ClearFiltersButton />} />;
}

// catchError's retry() re-fetches server children in a transition; a hand-rolled boundary re-renders the rejected ones.
function ChartError(_props: object, { retry }: ErrorInfo) {
  return (
    <Alert variant="destructive">
      <AlertCircleIcon aria-hidden />
      <AlertTitle>Could not load this card</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        <p>Something went wrong fetching the numbers.</p>
        <Button variant="outline" size="sm" onClick={() => retry()}>
          Retry
        </Button>
      </AlertDescription>
    </Alert>
  );
}

export const ChartBoundary = catchError(ChartError);
