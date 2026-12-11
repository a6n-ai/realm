import { createFileRoute } from "@tanstack/react-router";
import { AlarmClockIcon, CarrotIcon, LayersIcon, PackageIcon, SoupIcon, TicketPercentIcon } from "lucide-react";
import { SettingsDirectory as Directory, type DirectoryGroup } from "@foundry/console/settings-directory";

export const Route = createFileRoute("/app/staff/kitchen/catalog/")({ component: CatalogPage });

function CatalogPage() {
  const { shell } = Route.useRouteContext();
  const can = (p: (typeof shell.permissions)[number]) => shell.permissions.includes(p);
  // TiffinGrab's catalog groups, names and tiles, for the pages Gharka has.
  const groups: DirectoryGroup[] = [
    {
      title: "Menu",
      items: [
        { label: "Dishes & Categories", description: "Dishes, their recipes and plans", to: "/app/staff/kitchen/catalog/dishes", icon: SoupIcon, tone: "red", hidden: !can("kitchen:read") },
        { label: "Ingredients", description: "What dishes are made of, prices and yields", to: "/app/staff/kitchen/catalog/ingredients", icon: CarrotIcon, tone: "orange", hidden: !can("kitchen:read") },
      ],
    },
    {
      title: "Plans",
      items: [
        { label: "Plans", description: "The plans a customer picks from", to: "/app/staff/kitchen/catalog/plans", icon: LayersIcon, tone: "blue", hidden: !can("kitchen:read") },
        { label: "Meal sizes", description: "What the customer starts with", to: "/app/staff/kitchen/catalog/meal-sizes", icon: PackageIcon, tone: "indigo", hidden: !can("kitchen:read") },
      ],
    },
    {
      title: "Delivery and pricing",
      items: [
        { label: "Delivery settings", description: "Delivery days, cutoff and holidays", to: "/app/staff/kitchen/catalog/delivery", icon: AlarmClockIcon, tone: "sky", hidden: !can("settings:read") },
        { label: "Discounts", description: "Money off by plan length", to: "/app/staff/discounts", icon: TicketPercentIcon, tone: "pink", hidden: !can("discount:read") },
      ],
    },
  ];
  return <Directory groups={groups} search="Search catalog" />;
}
