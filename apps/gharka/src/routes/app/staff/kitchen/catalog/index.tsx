import { createFileRoute } from "@tanstack/react-router";
import { CalendarRangeIcon, CarrotIcon, Clock3Icon, LayersIcon, PackageIcon, RulerIcon, SoupIcon, TicketIcon, TicketPercentIcon } from "lucide-react";
import { SettingsDirectory as Directory, type DirectoryGroup } from "@foundry/ui/admin/settings-directory";

export const Route = createFileRoute("/app/staff/kitchen/catalog/")({ component: CatalogPage });

function CatalogPage() {
  const { shell } = Route.useRouteContext();
  const can = (p: (typeof shell.permissions)[number]) => shell.permissions.includes(p);
  // TiffinGrab's group names and tiles, in the order a new kitchen has to fill them in.
  const groups: DirectoryGroup[] = [
    {
      title: "Plans",
      items: [
        { label: "Portion sizes", description: "The sizes plans can offer", to: "/app/staff/kitchen/catalog/portion-sizes", icon: RulerIcon, tone: "green", hidden: !can("kitchen:read") },
        { label: "Meal times", description: "The meals of a day and what each one costs", to: "/app/staff/kitchen/catalog/meal-times", icon: Clock3Icon, tone: "teal", hidden: !can("kitchen:read") },
        { label: "Plans", description: "The plans a customer picks from", to: "/app/staff/kitchen/catalog/plans", icon: LayersIcon, tone: "blue", hidden: !can("kitchen:read") },
        { label: "Meal sizes", description: "What the customer starts with", to: "/app/staff/kitchen/catalog/meal-sizes", icon: PackageIcon, tone: "indigo", hidden: !can("kitchen:read") },
      ],
    },
    {
      title: "Menu",
      items: [
        { label: "Ingredients", description: "What dishes are made of, prices and yields", to: "/app/staff/kitchen/catalog/ingredients", icon: CarrotIcon, tone: "orange", hidden: !can("kitchen:read") },
        { label: "Dishes & Categories", description: "Dishes, their recipes and plans", to: "/app/staff/kitchen/catalog/dishes", icon: SoupIcon, tone: "red", hidden: !can("kitchen:read") },
      ],
    },
    {
      title: "Delivery and pricing",
      items: [
        { label: "Order periods", description: "The lengths and delivery days you sell", to: "/app/staff/kitchen/catalog/order-periods", icon: CalendarRangeIcon, tone: "sky", hidden: !can("settings:read") },
        { label: "Discounts", description: "Money off by order period and meal size", to: "/app/staff/kitchen/catalog/discounts", icon: TicketPercentIcon, tone: "pink", hidden: !can("discount:read") },
        { label: "Coupons", description: "Codes customers type for money off", to: "/app/staff/kitchen/catalog/coupons", icon: TicketIcon, tone: "gray", hidden: !can("kitchen:read") },
      ],
    },
  ];
  return <Directory groups={groups} search="Search catalog" />;
}
