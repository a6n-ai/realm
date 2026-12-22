import { Button } from "@foundry/ui/admin/button";
import { Checkbox } from "@foundry/ui/admin/checkbox";
import { Input } from "@foundry/ui/admin/input";
import { Label } from "@foundry/ui/admin/label";
import { Panel } from "@foundry/ui/admin/panel";
import { toast } from "@foundry/ui/admin/toast";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { refusalText } from "../../../../components/campaigns/refusal-text";
import { PageHeader } from "../../../../components/shell/page-header";
import { errorText } from "../../../../lib/error-copy";
import { announceFn } from "../../../../lib/notify/notify.fns";

const crumbs = [{ label: "Notifications", to: "/app/staff/notifications" }, { label: "Announce" }];
export const Route = createFileRoute("/app/staff/notifications/announce")({ component: AnnouncePage });

function AnnouncePage() {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  const [days, setDays] = useState("14");
  const [email, setEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const r = await announceFn({ data: { title, body, link: link.trim() || null, days: days ? Number(days) : null, email } });
      if (!r.ok) return setError(refusalText(r));
      toast.success(r.emails ? `Announced, and ${r.emails} emails are on their way` : "Announced");
      setTitle("");
      setBody("");
      setLink("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Announce" crumbs={crumbs} />
      <p className="px-4 pb-4 text-sm text-muted-foreground">A notice appears in every customer's bell. Customers who sign up after it is sent do not see it. It goes out once and cannot be edited or recalled.</p>
      <form
        className="grid gap-4 pb-8"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <Panel>
          <div className="grid gap-4 p-4">
            <div className="grid gap-1.5">
              <Label htmlFor="ann-title">Title</Label>
              <Input id="ann-title" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ann-body">Message</Label>
              <Input id="ann-body" required maxLength={500} value={body} onChange={(e) => setBody(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ann-link">Link (optional)</Label>
              <Input id="ann-link" placeholder="/app/home or https://…" maxLength={500} value={link} onChange={(e) => setLink(e.target.value)} />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>Remove it from the bell after</span>
              <Input aria-label="Days until it is removed" className="w-20" type="number" min={1} max={90} value={days} onChange={(e) => setDays(e.target.value)} />
              <span>days</span>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="ann-email" checked={email} onCheckedChange={(v) => setEmail(v === true)} />
              <Label htmlFor="ann-email">Also email every customer who has an address</Label>
            </div>
          </div>
        </Panel>
        {error ? (
          <p role="alert" className="px-4 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end px-4">
          <Button type="submit" disabled={busy}>
            {busy ? "Sending…" : "Send announcement"}
          </Button>
        </div>
      </form>
    </>
  );
}
