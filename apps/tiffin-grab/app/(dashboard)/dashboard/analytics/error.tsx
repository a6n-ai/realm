"use client";

import { LoadFailed } from "@foundry/ui/load-failed";

export default function AnalyticsError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <LoadFailed message="Something went wrong loading this tab." onRetry={reset} />;
}
