import { PageShell, SkeletonPageHeader } from "@/components/ds";
import { SettingsColumns, SettingsGroupSkeleton } from "../../settings/_components/grouped-list";
import { catalogGroups } from "../catalog-index-view";

export default function Loading() {
  return (
    <div aria-busy="true" className="contents">
      <PageShell>
        <SkeletonPageHeader />
        <SettingsColumns>
          {catalogGroups().map((g) => (
            <SettingsGroupSkeleton key={g.title} rows={g.rows.length} />
          ))}
        </SettingsColumns>
      </PageShell>
    </div>
  );
}
