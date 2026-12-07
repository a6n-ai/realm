import { createErrorText } from "@foundry/console/error-text";

export const { errorText, reasonText } = createErrorText({
  forbidden: "You do not have access to do that.",
  unauthorized: "Your session ended. Sign in again.",
  invalid: "Check the details and try again.",
  password_exists: "This account already has a password. Change it from Account.",
  bad_origin: "That request was blocked. Reload the page and try again.",
  no_organization: "You are not in any organisation yet.",
  not_found: "That record no longer exists.",
  "not found": "That record no longer exists.",
  mail_unavailable: "Mail is not available right now.",
  already_active: "That person is already on the team.",
  already_removed: "That person is already removed.",
  self: "You cannot remove yourself.",
  last_owner: "An organisation needs at least one owner.",
  role_not_grantable: "You cannot give or take away a role with access you do not have.",
  unknown_role: "That role does not exist.",
  builtin_role: "Built-in roles cannot be changed.",
  name_taken: "That name is already used.",
  role_in_use: "Someone still has this role. Give them another role first.",
  not_a_member: "Only members of this organisation can join its teams.",
  already_in_team: "That person is already in the team.",
  // Relay send refusals, shown when an invite could not be mailed.
  no_default_sender: "Relay has no default sender for this app. Set one in Relay, then resend the invite.",
  sender_not_verified: "Relay does not let this app send from its sender address. Check the app's senders in Relay.",
  quota_exceeded: "Relay's monthly send quota is used up.",
  workspace_suspended: "The Relay workspace is suspended.",
});
