import {
  AlarmClockIcon,
  ArrowLeftRightIcon,
  CalculatorIcon,
  CookingPotIcon,
  LayersIcon,
  ListChecksIcon,
  type LucideIcon,
  PackageIcon,
  SoupIcon,
  TicketPercentIcon,
  UtensilsCrossedIcon,
} from "lucide-react";
import { PageHeader, PageShell } from "@/components/ds";
import { catalogIndexEntries } from "@/lib/catalog/resource-config";
import type { Tone } from "@/lib/plugins";
import { SettingsColumns, SettingsGroup, SettingsRow } from "../settings/_components/grouped-list";
import { IconTile } from "../settings/_components/icon-tile";

type Row = { key: string; label?: string; description: string; icon: LucideIcon; tone: Tone };

// Grouped like Settings. A resource missing here still shows, under "Other".
const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: "Menu",
    rows: [
      { key: "food-categories", description: "The kinds of food on sale", icon: UtensilsCrossedIcon, tone: "orange" },
      { key: "dishes", description: "Dishes, their categories and photos", icon: SoupIcon, tone: "red" },
    ],
  },
  {
    title: "Plans",
    rows: [
      { key: "plans", description: "The plans a customer picks from", icon: LayersIcon, tone: "blue" },
      { key: "meal-sizes", description: "What the customer starts with", icon: PackageIcon, tone: "indigo" },
      // Not ResourceDefs: bespoke list pages for directional pairs and meal constraints.
      { key: "swaps", label: "Swap Rules", description: "Which categories can exchange", icon: ArrowLeftRightIcon, tone: "teal" },
      { key: "meal-rules", label: "Meal Rules", description: "Limits the final meal must obey", icon: ListChecksIcon, tone: "green" },
    ],
  },
  {
    title: "Delivery and pricing",
    rows: [
      { key: "delivery-frequencies", description: "Delivery days and tiffins per week", icon: AlarmClockIcon, tone: "sky" },
      { key: "discounts", description: "Money off by plan length and eating days", icon: TicketPercentIcon, tone: "pink" },
      { key: "cost-rates", description: "What ingredients and packing cost", icon: CalculatorIcon, tone: "gray" },
    ],
  },
];

const BESPOKE = new Set(["swaps", "meal-rules"]);

export function catalogGroups() {
  const labels = new Map(catalogIndexEntries().map((r) => [r.key as string, r.label]));
  const placed = new Set(GROUPS.flatMap((g) => g.rows.map((r) => r.key)));
  const other = [...labels].filter(([key]) => !placed.has(key)).map(([key, label]) => ({ key, label, description: `Edit ${label.toLowerCase()}`, icon: CookingPotIcon, tone: "gray" as Tone }));
  return [...GROUPS, ...(other.length ? [{ title: "Other", rows: other }] : [])]
    .map((g) => ({ title: g.title, rows: g.rows.filter((r) => BESPOKE.has(r.key) || labels.has(r.key)).map((r) => ({ ...r, label: r.label ?? labels.get(r.key)! })) }))
    .filter((g) => g.rows.length);
}

export function CatalogIndexView() {
  return (
    <PageShell>
      <PageHeader icon={UtensilsCrossedIcon} title="Catalog" />
      <SettingsColumns>
        {catalogGroups().map((g) => (
          <SettingsGroup key={g.title} title={g.title}>
            {g.rows.map((r) => (
              <SettingsRow key={r.key} href={`/dashboard/catalog/${r.key}`} tile={<IconTile icon={r.icon} tone={r.tone} />} label={r.label} description={r.description} />
            ))}
          </SettingsGroup>
        ))}
      </SettingsColumns>
    </PageShell>
  );
}
