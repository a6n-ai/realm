"use client";

import { useRouter } from "@/lib/web/navigation";
import { useTransition } from "react";
import { Button } from "@foundry/ui/button";

export function RetryButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => start(() => router.refresh())}>
      {pending ? "Retrying..." : "Retry"}
    </Button>
  );
}
