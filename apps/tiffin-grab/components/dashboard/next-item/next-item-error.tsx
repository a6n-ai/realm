"use client";

import { useRouter } from "@/lib/web/navigation";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { Button } from "@foundry/ui/button";

export function NextItemError({ message }: { message: string }) {
  const router = useRouter();
  return (
    <Alert variant="destructive">
      <AlertTitle>Could not load this queue</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
      <Button variant="outline" size="sm" className="mt-2 w-fit" onClick={() => router.refresh()}>
        Retry
      </Button>
    </Alert>
  );
}
