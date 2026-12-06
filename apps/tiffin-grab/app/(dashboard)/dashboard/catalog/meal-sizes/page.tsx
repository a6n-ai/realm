import { Suspense } from "react";
import { UtensilsIcon } from "lucide-react";
import { PageHeader, PageShell, SectionCard } from "@/components/ds";
import { requirePagePermission } from "@/lib/auth/guards";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { deliveryFrequencies } from "@/db/schema";
import { getTrialSettings } from "@/lib/trial/trial-settings.service";
import { getAppSettings } from "@/lib/settings";
import { resolveRequestOrg } from "@/lib/tenant/resolve-request-org";
import { scopedTo } from "@/lib/catalog/load";
import { foodCategoryRef } from "@/lib/catalog/food-category-ref";
import { TEMPLATES, weeklyLimits } from "@/lib/catalog/templates";
import { orderDeliveryDays, type DayOfWeek } from "@/lib/deliveries/schedule/delivery-days";
import { CatalogData, type SearchParams } from "../catalog-data";
import { ResourceEditorSkeleton } from "../[resource]/resource-editor";
import { GroupedResourceTabs } from "../grouped-resource-tabs";
import { TrialSettingsForm, TrialSettingsSkeleton } from "./trial-settings-form";

async function TrialSettingsData() {
  await requirePagePermission({ catalog: ["read"] });
  const orgId = await resolveRequestOrg();
  // Inactive categories included, and their delivery options straight from the table: staff set Health up before it is live.
  const [categories, app, options] = await Promise.all([
    foodCategoryRef({ fresh: true }),
    getAppSettings(),
    db.select({ key: deliveryFrequencies.key, name: deliveryFrequencies.name, weekdays: deliveryFrequencies.weekdays, foodCategory: deliveryFrequencies.foodCategory })
      .from(deliveryFrequencies)
      .where(and(eq(deliveryFrequencies.active, true), scopedTo(deliveryFrequencies.organizationId, orgId)))
      .orderBy(asc(deliveryFrequencies.id)),
  ]);
  const forms = await Promise.all(categories.map(async (c) => {
    const template = TEMPLATES[c.template];
    const frequencies = options.filter((f) => f.foodCategory === c.key).map((f) => ({
      key: f.key,
      name: f.name,
      weekdays: orderDeliveryDays({ frequencyKey: f.key, weekdays: f.weekdays as DayOfWeek[] | null, includeSaturday: false, includeSunday: false }),
    }));
    return (
      <TrialSettingsForm
        key={c.key}
        category={{ key: c.key, name: c.name, active: c.active, unit: template.unit, ordering: template.ordering, weeklyMax: weeklyLimits(c, template, app).max }}
        value={await getTrialSettings(orgId, c.key)}
        frequencies={frequencies}
      />
    );
  }));
  return <div className="flex flex-col gap-6">{forms}</div>;
}

// Static route shadows catalog/[resource] for meal-sizes, same as delivery settings.
export default function MealSizesPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <PageShell>
      <PageHeader icon={UtensilsIcon} title="Meal sizes" />
      <SectionCard title="Entries">
        <GroupedResourceTabs
          tabs={[
            {
              value: "sizes",
              label: "Sizes",
              content: (
                <Suspense fallback={<ResourceEditorSkeleton resource="meal-sizes" />}>
                  <CatalogData resource="meal-sizes" searchParams={searchParams} />
                </Suspense>
              ),
            },
            {
              value: "trial",
              label: "Trial",
              content: (
                <Suspense fallback={<TrialSettingsSkeleton />}>
                  <TrialSettingsData />
                </Suspense>
              ),
            },
          ]}
        />
      </SectionCard>
    </PageShell>
  );
}
