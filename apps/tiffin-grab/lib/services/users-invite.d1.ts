import { headers } from "@/lib/web/headers";
import { createStaffInvite } from "@foundry/auth";
import { ValidationError } from "@foundry/commons";
import { getAuthD1 } from "@/lib/auth/index.d1";
import { sendStaffInviteLink } from "@/lib/auth/invite-links.d1";
import { eq } from "drizzle-orm";
import { db } from "@/db/d1/client";
import { users } from "@/db/d1/schema";

const { inviteStaff } = createStaffInvite({
  // `role` is the ORG role (it rides on the invitation); the account itself is always the staff marker.
  createUser: async ({ email, name }) => {
    // No `password` field on purpose: with none, the admin plugin creates the user with no credential account at all.
    const res = await getAuthD1().api.createUser({ body: { email, name, role: "member" } });
    const created = res.user as { id: string; publicId?: string; email: string };
    // On D1 the id is the public id.
    return { publicId: created.publicId ?? created.id, email: created.email, id: created.id };
  },
  // Narrow on purpose: the account was created a moment ago in this flow and is not yet visible to the caller through the client scope.
  markPasswordUnset: async (publicId) => {
    await db.update(users).set({ passwordSet: false }).where(eq(users.id, publicId));
  },
  inviteMember: async (input) => {
    const invitation = await getAuthD1().api.createInvitation({
      body: { ...input.body, role: input.body.role as "member" },
      headers: await headers(),
    });
    await sendStaffInviteLink({ email: input.body.email, role: input.body.role, invitationId: invitation.id });
    return invitation;
  },
});

/**
 * Create a staff account with no credential and a real organization invitation. The invite email's magic link signs the
 * invitee in, accepts the invitation, and lands on /set-password.
 */
export async function inviteUser(input: { email: string; name: string; role: string; organizationId: string }) {
  // createInvitation checks the caller's rights only after createUser has run, so check first: a refusal never leaves a
  // credential-less account with no invitation behind.
  const allowed = await getAuthD1()
    .api.hasPermission({
      headers: await headers(),
      body: { organizationId: input.organizationId, permissions: { invitation: ["create"] } },
    })
    .then(
      (r) => r.success,
      () => false,
    );
  if (!allowed) throw new ValidationError("You can't invite staff to this organization. Switch to one you're an admin of.");
  return inviteStaff(input);
}
