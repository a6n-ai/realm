import { ArrowLeftIcon } from "lucide-react";
import Link from "@/lib/web/link";

export function BackToCampaigns({ href }: { href: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
      <ArrowLeftIcon aria-hidden className="size-4" />
      Back to campaigns
    </Link>
  );
}
