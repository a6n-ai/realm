"use client";

import { useRouter } from "@/lib/web/navigation";
import { LoadFailed } from "@foundry/ui/load-failed";

export function NextItemError({ message }: { message: string }) {
  const router = useRouter();
  return <LoadFailed message={message} onRetry={() => router.refresh()} />;
}
