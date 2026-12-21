import { useConsoleRouter } from "@foundry/ui/admin/router";
import type { PlanOption } from "../../lib/menu/service";
import { Choice } from "../customers/forms";

const ALL = "all";

/** Shows the menu as one plan's customers get it. The choice lives in the URL, so a view and a date keep it. */
export function PlanFilter({ plans, plan, view, date }: { plans: PlanOption[]; plan?: string; view?: "day"; date?: string }) {
  const navigate = useConsoleRouter().useNavigate();
  if (plans.length < 2) return null;
  return (
    <div className="w-full sm:w-48 print:hidden">
      <Choice
        id="menu-plan"
        value={plan ?? ALL}
        placeholder="Plan"
        options={[{ value: ALL, label: "All plans" }, ...plans.map((p) => ({ value: p.key, label: p.name }))]}
        onChange={(v) => navigate({ search: { view, date, plan: v === ALL ? undefined : v } })}
      />
    </div>
  );
}
