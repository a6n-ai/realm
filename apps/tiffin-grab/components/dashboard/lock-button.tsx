"use client";

import { useRouter } from "@/lib/web/navigation";
import { LockIcon } from "lucide-react";
import { toast } from "@foundry/ui/toast";
import { lockSession } from "@/lib/auth/lock-actions";
import { Button } from "@foundry/ui/button";

// Without a PIN, send them to set one: locking would strand them on /lock.
export function LockButton({ hasPin }: { hasPin: boolean }) {
  const router = useRouter();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={hasPin ? "Lock session" : "Set up PIN lock"}
      title={hasPin ? "Lock session" : "Set up PIN lock"}
      onClick={async () => {
        if (!hasPin) {
          toast.info("Set a PIN to start using the lock feature.");
          router.push("/dashboard/account/security");
          return;
        }
        await lockSession();
        router.push("/lock");
      }}
    >
      <LockIcon className="size-4" />
    </Button>
  );
}
