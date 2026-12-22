import { SettingsDirectory as Directory, type DirectoryGroup } from "@foundry/ui/admin/settings-directory";
import { createFileRoute } from "@tanstack/react-router";
import { BarChart3Icon, BellRingIcon, MailCheckIcon, MegaphoneIcon, MailXIcon, ScrollTextIcon } from "lucide-react";
import { PageHeader } from "../../../../components/shell/page-header";

export const Route = createFileRoute("/app/staff/notifications/")({ component: NotificationsHome });

function NotificationsHome() {
  const { shell } = Route.useRouteContext();
  const can = (p: (typeof shell.permissions)[number]) => shell.permissions.includes(p);
  const groups: DirectoryGroup[] = [
    {
      title: "Emails",
      items: [
        { label: "Email log", description: "Every email sent to customers, and whether it arrived", to: "/app/staff/notifications/log", icon: ScrollTextIcon, tone: "blue", hidden: !can("notification:read") },
        { label: "Templates", description: "The wording of each automatic email", to: "/app/staff/notifications/templates", icon: MailCheckIcon, tone: "indigo", hidden: !can("notification:read") },
        { label: "Reminders", description: "Payment and renewal reminders, and when they go out", to: "/app/staff/notifications/reminders", icon: BellRingIcon, tone: "orange", hidden: !can("notification:read") },
      ],
    },
    {
      title: "Announcements",
      items: [
        { label: "Announce", description: "A notice in every customer's bell, and optionally by email", to: "/app/staff/notifications/announce", icon: MegaphoneIcon, tone: "green", hidden: !can("notification:write") },
      ],
    },
    {
      title: "Audience",
      items: [
        { label: "Unsubscribed", description: "People who asked not to get marketing email", to: "/app/staff/notifications/unsubscribed", icon: MailXIcon, tone: "red", hidden: !can("notification:read") },
        { label: "Analytics", description: "What was sent, delivered and held back", to: "/app/staff/notifications/analytics", icon: BarChart3Icon, tone: "sky", hidden: !can("notification:read") },
      ],
    },
  ];
  return (
    <>
      <PageHeader title="Notifications" crumbs={[{ label: "Notifications" }]} />
      <Directory groups={groups} search="Search notifications" />
    </>
  );
}
