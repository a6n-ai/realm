import { useState } from "react";
import type { CatalogMealStyle } from "@/lib/catalog/types";
import { ChoiceGroup, SegmentOption } from "@/components/kit";
import { makeCategoryLook } from "@/components/kit/category-look";

/** Tiffins | Bowls | Paranthas, under the diet. */
export function StepStyle({ styles, value, onChange }: { styles: CatalogMealStyle[]; value: string; onChange: (key: string) => void }) {
  const [look] = useState(makeCategoryLook);
  const description = styles.find((s) => s.key === value)?.description;
  return (
    <div className="flex flex-col gap-2">
      <ChoiceGroup label="Meal style" value={value} onChange={onChange} className="c-seg w-full !rounded-3xl overflow-x-auto">
        {styles.map((s) => {
          const Icon = look(s.key, s.icon).icon;
          return (
            <SegmentOption key={s.key} value={s.key} className="flex shrink-0 flex-col items-center justify-center gap-1 !rounded-[1.25rem] !px-2 py-2 whitespace-nowrap sm:flex-row sm:gap-2">
              <Icon aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
              {s.name}
            </SegmentOption>
          );
        })}
      </ChoiceGroup>
      {description ? <p className="text-footnote text-muted-foreground">{description}</p> : null}
    </div>
  );
}
