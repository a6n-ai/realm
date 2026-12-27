import { PageHeader, PageShell } from "@foundry/design-system";
import { PageLoading, type PageLoadingProps } from "@foundry/navigation/page-loading";
import type { ComponentProps } from "react";

type Props = Omit<ComponentProps<typeof PageHeader>, "actions"> & Omit<PageLoadingProps, "header" | "className">;

/** A staff page while its data loads: the real title, then the shared placeholders. */
export function LoadingView({ layout, stats, toolbar, columns, rows, ...header }: Props) {
  return (
    <PageShell>
      <PageLoading header={<PageHeader {...header} />} layout={layout} stats={stats} toolbar={toolbar} columns={columns} rows={rows} />
    </PageShell>
  );
}
