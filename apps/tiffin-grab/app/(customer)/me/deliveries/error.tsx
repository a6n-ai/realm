"use client";
import { LoadFailed } from "@foundry/ui/load-failed";
import { Card } from "@/components/kit";

export default function DeliveriesError({ reset }: { error: Error; reset: () => void }) {
  return (
    <Card className="p-6">
      <LoadFailed message="Couldn't load your deliveries. Check your connection and try again." onRetry={reset} />
    </Card>
  );
}
