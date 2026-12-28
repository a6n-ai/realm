"use client";

import { LoadFailed } from "@foundry/ui/load-failed";

export default function CustomerGroupsError({ error, reset }: { error: Error; reset: () => void }) {
  return <LoadFailed message={error.message || "Could not load customer groups."} onRetry={reset} />;
}
