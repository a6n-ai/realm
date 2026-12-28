"use client";

import { LoadFailed } from "@foundry/ui/load-failed";
import { SectionCard } from "@/components/ds";

export default function OrganizationError({ reset }: { error: Error; reset: () => void }) {
  return (
    <SectionCard title="Couldn't load this section">
      <LoadFailed message="Something went wrong while loading. Your data is safe; try again." onRetry={reset} />
    </SectionCard>
  );
}
