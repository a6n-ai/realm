import { requirePagePermission } from "@/lib/auth/guards";
import { Suspense } from "react";
import { CatalogData, type SearchParams } from "../catalog-data";
import { ResourceEditorSkeleton } from "../[resource]/resource-editor";
import { DishesView } from "./dishes-view";

// Static route: one tabbed card for "dishes", "addons" and "dish-categories", each still its own RESOURCES entry.
export default async function DishesAndCategoriesPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePagePermission({ catalog: ["read"] });
  return (
    <DishesView
      dishes={
        <Suspense fallback={<ResourceEditorSkeleton resource="dishes" />}>
          <CatalogData resource="dishes" searchParams={searchParams} />
        </Suspense>
      }
      addons={
        <Suspense fallback={<ResourceEditorSkeleton resource="addons" />}>
          <CatalogData resource="addons" searchParams={searchParams} />
        </Suspense>
      }
      categories={
        <Suspense fallback={<ResourceEditorSkeleton resource="dish-categories" />}>
          <CatalogData resource="dish-categories" searchParams={searchParams} />
        </Suspense>
      }
    />
  );
}
