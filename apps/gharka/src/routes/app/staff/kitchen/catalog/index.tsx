import { createFileRoute } from "@tanstack/react-router";
import { AlarmClockIcon, CalendarIcon, CarrotIcon, LayersIcon, SoupIcon, TicketPercentIcon, UtensilsIcon } from "lucide-react";
import { Directory, type DirectoryGroup } from "../../../../../components/page/directory";

export const Route = createFileRoute("/app/staff/kitchen/catalog/")({ component: CatalogPage });

function CatalogPage() {
  const { shell } = Route.useRouteContext();
  const can = (p: (typeof shell.permissions)[number]) => shell.permissions.includes(p);
  const groups: DirectoryGroup[] = [
    {
      title: "Menu",
      items: [
        { label: "Plans", description: "Daily targets for each portion", to: "/app/staff/kitchen/catalog/plans", icon: LayersIcon, tone: "blue", hidden: !can("kitchen:read") },
        { label: "Meal sizes", description: "Prices and amounts for each plan, portion and meals", to: "/app/staff/kitchen/catalog/meal-sizes", icon: SoupIcon, tone: "indigo", hidden: !can("kitchen:read") },
        { label: "Dishes", description: "Dishes, their recipes and plans", to: "/app/staff/kitchen/catalog/dishes", icon: UtensilsIcon, tone: "teal", hidden: !can("kitchen:read") },
        { label: "Ingredients", description: "What dishes are made of, prices and yields", to: "/app/staff/kitchen/catalog/ingredients", icon: CarrotIcon, tone: "orange", hidden: !can("kitchen:read") },
        { label: "Weekly menus", description: "The dishes served on each day of the cycle", to: "/app/staff/kitchen", icon: CalendarIcon, tone: "green", hidden: !can("kitchen:read") },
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
