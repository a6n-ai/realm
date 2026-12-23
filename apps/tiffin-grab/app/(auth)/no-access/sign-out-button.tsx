"use client";

import { LogOutIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";
import { signOut } from "@/lib/auth/client";

export function SignOutButton() {
  return (
    <Button
      variant="outline"
      className="h-12 w-full rounded-xl text-base font-semibold"
      onClick={() => void signOut()}
    >
      <LogOutIcon data-icon="inline-start" />
      Sign out
    </Button>
  );
}
