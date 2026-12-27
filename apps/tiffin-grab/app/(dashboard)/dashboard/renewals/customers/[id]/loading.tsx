import { RefreshCwIcon } from "lucide-react";
import { PageShell, PageHeader } from "@/components/ds";
import { RenewalSectionsSkeleton } from "./renewal-sections-skeleton";

export default function Loading() {
  return (
    <div aria-busy="true" className="contents">
      <PageShell>
        <PageHeader icon={RefreshCwIcon} title="Renewal" />
        <RenewalSectionsSkeleton />
      </PageShell>
    </div>
  );
}
