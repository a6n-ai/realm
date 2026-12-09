import Link from "@/lib/web/link";
import { ListIcon, UsersIcon } from "lucide-react";
import { ResponsiveDialog, StatCard } from "@foundry/design-system";
import { Button } from "@foundry/ui/button";
import { ContactListFromSegment } from "@relay/engine/ui/contact-list-from-segment";
import { ContactListManualAdd } from "@relay/engine/ui/contact-list-manual-add";

export function ContactListStats({ lists, contacts }: { lists: number; contacts: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <StatCard label="Lists" value={lists} icon={ListIcon} />
      <StatCard label="Total contacts" value={contacts} icon={UsersIcon} />
    </div>
  );
}

export function ContactListActions() {
  return (
    <div className="flex gap-2">
      <ResponsiveDialog
        title="Create from existing customers"
        description="Snapshot customers matching filters (min orders, min spend) into a list. Doesn't update live — use Resync to pull in new matches."
        trigger={<Button variant="outline">Create from customers</Button>}
      >
        <div>
          <ContactListFromSegment requiresVerifiedPhone />
        </div>
      </ResponsiveDialog>
      <Button render={<Link href="/dashboard/notifications/contact-lists/import" />}>Import CSV</Button>
      <ResponsiveDialog
        title="Add contacts by hand"
        description="For a handful of people — no spreadsheet needed."
        trigger={<Button variant="outline">Add manually</Button>}
      >
        <div>
          <ContactListManualAdd />
        </div>
      </ResponsiveDialog>
    </div>
  );
}
