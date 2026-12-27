import { PageHeader } from "@foundry/design-system";
import { PageLoading } from "@foundry/navigation/page-loading";
import type { ComponentProps } from "react";

type Props = Omit<ComponentProps<typeof PageHeader>, "actions"> & { layout?: ComponentProps<typeof PageLoading>["layout"] };

/** A family portal page while its data loads: the real title, then the shared placeholders. */
export function PageSkeleton({ layout = "cards", ...header }: Props) {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageLoading header={<PageHeader {...header} />} layout={layout} rows={layout === "cards" ? 3 : undefined} />
    </div>
  );
}
