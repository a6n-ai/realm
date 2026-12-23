import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseSync } from "vite";
import { describe, expect, it } from "vitest";

const GUARDS = ["requirePermission", "requireAdmin", "requireStaff", "requireRole"];

// A customer action cannot use requirePermission (the customer role holds none), so it checks the session itself,
// or a service does. `via` is a call that must stay in the action body.
const SELF_CHECKED: Record<string, { via: string; why: string }> = {
  "app/(auth)/set-password/actions.ts#setInitialPassword": { via: "getSession", why: "needs a signed-in user of any role; changes only that user's credential" },
  "lib/auth/organization-actions.ts#switchActiveOrganization": { via: "getSession", why: "any signed-in user, and the org must be one they belong to" },
  "app/(customer)/me/account/actions.ts#updateUsernameAction": { via: "getSession", why: "customer role only, edits their own username" },
  "app/(customer)/me/account/actions.ts#updateDisplayNameAction": { via: "getSession", why: "customer role only, edits their own name" },
  "app/(customer)/me/account/avatar-actions.ts#updateMyAvatar": { via: "getSession", why: "customer role only, edits their own avatar" },
  "app/(customer)/me/account/avatar-actions.ts#removeMyAvatar": { via: "getSession", why: "customer role only, edits their own avatar" },
  "app/(customer)/me/pay/actions.ts#claimPaymentAction": { via: "getSession", why: "customer role only; the service scopes the payment to that user" },
  "app/(customer)/me/book/actions.ts#quoteAction": { via: "familyId", why: "familyId() is the customer-role session check" },
  "app/(customer)/me/book/actions.ts#createChildAction": { via: "familyId", why: "familyId() is the customer-role session check" },
  "app/(customer)/me/book/actions.ts#bookAction": { via: "familyId", why: "familyId() is the customer-role session check" },
  "app/(customer)/me/friends/actions.ts#searchFriendsAction": { via: "viewer", why: "viewer() is the customer-role session check" },
  "app/(customer)/me/friends/actions.ts#friendAction": { via: "viewer", why: "viewer() is the customer-role session check" },
  "app/(customer)/me/friends/actions.ts#acceptInviteAction": { via: "viewer", why: "viewer() is the customer-role session check" },
  "app/(customer)/me/welcome/actions.ts#answerPersonalizationAction": { via: "personalizationService.answer", why: "the service's requireCustomer() checks the signed-in customer" },
  "app/(customer)/me/welcome/actions.ts#skipPersonalizationAction": { via: "personalizationService.skip", why: "the service's requireCustomer() checks the signed-in customer" },
  "app/(customer)/me/support/actions.ts#createTicket": { via: "ticketsService.create", why: "the service's actor() needs a session and stamps the ticket with it" },
  "app/(customer)/me/support/actions.ts#replyTicket": { via: "ticketsService.reply", why: "the service's assertAccess() allows staff or the ticket's owner" },
  "app/(dashboard)/dashboard/settings/personalization/actions.ts#createQuestionAction": { via: "run", why: "run() calls requireAdmin() first" },
  "app/(dashboard)/dashboard/settings/personalization/actions.ts#updateQuestionAction": { via: "run", why: "run() calls requireAdmin() first" },
  "app/(dashboard)/dashboard/settings/personalization/actions.ts#deleteQuestionAction": { via: "run", why: "run() calls requireAdmin() first" },
  "app/(dashboard)/dashboard/settings/personalization/actions.ts#reorderQuestionsAction": { via: "run", why: "run() calls requireAdmin() first" },
  "app/(dashboard)/dashboard/settings/users/actions.ts#inviteUserFormAction": { via: "inviteUserAction", why: "inviteUserAction calls requirePermission() first" },
};

const PUBLIC: Record<string, string> = {
  "app/(auth)/signup/actions.ts#signUpCustomer": "public customer sign-up; creates only a role-user account for the caller's own email",
  "app/(auth)/accept-invitation/actions.ts#acceptInvitationAction": "the emailed one-time code is the credential",
  "app/(customer)/me/friends/actions.ts#dismissInviteAction": "only deletes the caller's own invite cookie",
};

type Node = { type: string; directive?: string; declaration?: { type: string; id?: { name: string } | null; body?: { start: number; end: number } } | null };

function actions() {
  const files = execFileSync("git", ["ls-files", "."], { encoding: "utf8" }).split("\n").filter((f) => /\.tsx?$/.test(f) && !/__tests__|\.test\./.test(f));
  return files.flatMap((file) => {
    const code = readFileSync(file, "utf8");
    if (!code.includes("use server")) return [];
    const body = parseSync(file, code).program.body as unknown as Node[];
    if (body[0]?.directive !== "use server") return [];
    return body.flatMap((n) => (n.declaration?.type === "FunctionDeclaration" ? [{ key: `${file}#${n.declaration.id!.name}`, body: code.slice(n.declaration.body!.start, n.declaration.body!.end) }] : []));
  });
}

const calls = (body: string, name: string) => new RegExp(`\\b${name.replace(/\./g, "\\.")}\\s*(<[^>]*>)?\\(`).test(body.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ""));
const all = actions();

describe("every server action decides who may call it", () => {
  it("finds the actions", () => {
    expect(all.length).toBeGreaterThan(50);
    expect(new Set(all.map((a) => a.key.split("#")[0])).size).toBeGreaterThanOrEqual(24);
  });

  it("calls a guard, or is listed with the check it makes or the reason it is public", () => {
    const undecided = all.filter((a) => !GUARDS.some((g) => calls(a.body, g)) && !(a.key in PUBLIC) && !(a.key in SELF_CHECKED)).map((a) => a.key);
    expect(undecided).toEqual([]);
  });

  it("still makes the check each self-checked action is listed with", () => {
    const broken = Object.entries(SELF_CHECKED).filter(([key, { via }]) => {
      const action = all.find((a) => a.key === key);
      return !action || !calls(action.body, via);
    });
    expect(broken.map(([key]) => key)).toEqual([]);
  });

  it("keeps no entry for an action that is gone, and gives every entry a reason", () => {
    const keys = new Set(all.map((a) => a.key));
    expect([...Object.keys(PUBLIC), ...Object.keys(SELF_CHECKED)].filter((k) => !keys.has(k))).toEqual([]);
    for (const [key, reason] of Object.entries(PUBLIC)) expect(reason.trim(), key).not.toBe("");
    for (const [key, { why }] of Object.entries(SELF_CHECKED)) expect(why.trim(), key).not.toBe("");
  });
});
