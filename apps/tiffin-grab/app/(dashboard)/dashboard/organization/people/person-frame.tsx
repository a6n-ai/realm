import type { ReactNode } from "react";
import Link from "@/lib/web/link";
import { ArrowLeftIcon } from "lucide-react";

export function PersonFrame({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-6">
      <Link href="/dashboard/organization/people" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground md:hidden">
        <ArrowLeftIcon className="size-4" /> Back to People
      </Link>
      {children}
    </div>
  );
}
