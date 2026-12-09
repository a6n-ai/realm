import Link from "next/link";
import { UserIcon } from "lucide-react";
import { FriendsPanel, PageHeader, PageShell } from "@foundry/design-system";
import { Button } from "@foundry/ui/button";
import { ProfileHero } from "@/components/customer/profile/profile-hero";
import type { friendsPageData } from "@/lib/customer/friends.page-data";
import { friendAction, searchFriendsAction } from "./actions";

export function FriendsView({ lists, inviteUrl, name, username, image }: Awaited<ReturnType<typeof friendsPageData>>) {
  return (
    <PageShell>
      <PageHeader
        icon={UserIcon}
        title="Profile"
        subtitle="Your name, username, invite link, and friends."
        actions={<Button size="sm" variant="outline" render={<Link href="/me/account?section=profile" />}>Edit profile</Button>}
      />
      <div className="mx-auto flex max-w-xl flex-col gap-6">
        <ProfileHero name={name} username={username} image={image} editHref="/me/account?section=profile" />
        <FriendsPanel {...lists} inviteUrl={inviteUrl} search={searchFriendsAction} act={friendAction} accountHref="/me/account?section=profile" />
      </div>
    </PageShell>
  );
}
