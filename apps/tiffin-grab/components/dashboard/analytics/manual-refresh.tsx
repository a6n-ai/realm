"use client";

import { useTransition } from "react";
import { useRouter } from "@/lib/web/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@foundry/ui/button";

export function ManualRefresh() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() => startTransition(() => router.refresh())}
    >
      <RefreshCw className={`size-3.5 ${pending ? "animate-spin" : ""}`} aria-hidden />
      {pending ? "Refreshing…" : "Refresh"}
    </Button>
  );
}
