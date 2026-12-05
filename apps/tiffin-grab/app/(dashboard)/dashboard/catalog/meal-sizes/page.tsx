import { Suspense } from "react";
import { requirePagePermission } from "@/lib/auth/guards";
import { trialSettingsPageData } from "@/lib/catalog/catalog.page-data";
import { CatalogData, type SearchParams } from "../catalog-data";
import { ResourceEditorSkeleton } from "../[resource]/resource-editor";
import { MealSizesView } from "./meal-sizes-view";
import { TrialSettingsForm, TrialSettingsSkeleton } from "./trial-settings-form";

async function TrialSettingsData() {
  await requirePagePermission({ catalog: ["read"] });
  return <TrialSettingsForm {...await trialSettingsPageData()} />;
}

// Static route shadows catalog/[resource] for meal-sizes, same as delivery settings.
export default function MealSizesPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <MealSizesView
      sizes={
        <Suspense fallback={<ResourceEditorSkeleton resource="meal-sizes" />}>
          <CatalogData resource="meal-sizes" searchParams={searchParams} />
        </Suspense>
      }
      trial={
        <Suspense fallback={<TrialSettingsSkeleton />}>
          <TrialSettingsData />
        </Suspense>
      }
    />
  );
}
