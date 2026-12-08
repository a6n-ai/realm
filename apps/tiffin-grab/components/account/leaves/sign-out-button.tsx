"use client";
import { signOut } from "@/lib/auth/client";
import { Button } from "@foundry/ui/button";

export function SignOutButton() {
  return (
    <Button
      variant="outline"
      onClick={() => void signOut()}
    >
      Sign out
    </Button>
  );
}
