import Link from "@/lib/web/link";
import { ArrowLeftIcon, UploadIcon } from "lucide-react";
import { PageHeader } from "@foundry/design-system";
import { Button } from "@foundry/ui/button";
import { Card } from "@foundry/ui/card";
import { ContactListUpload } from "@relay/engine/ui/contact-list-upload";

export function ImportView() {
  return (
    <div className="space-y-6">
      <PageHeader
        icon={UploadIcon}
        title="Import a list"
        subtitle="CSV. Preview and pick which contacts to keep before anything is saved."
        actions={
          <Button variant="outline" render={<Link href="/dashboard/notifications/contact-lists" />}>
              <ArrowLeftIcon />
              Back to contact lists
            </Button>
        }
      />
      <Card className="p-4">
        <ContactListUpload />
      </Card>
    </div>
  );
}
