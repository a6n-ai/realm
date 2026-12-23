"use client";

import Link from "@/lib/web/link";
import { HomeIcon } from "lucide-react";
import { Button } from "@foundry/ui/button";

// No Back button: auth screens are entry points.
export function AuthNav() {
  return (
    <nav className="absolute inset-x-0 top-0 flex items-center justify-end p-4 md:p-6">
      <Button variant="ghost" size="sm" className="gap-1.5 transition-transform duration-200 ease-soft hover:-translate-y-0.5 active:scale-[0.97]" render={<Link href="/" />}>
          <HomeIcon className="size-4" />
          Home
        </Button>
    </nav>
  );
}
