import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseSync } from "vite";
import { describe, expect, it } from "vitest";
import { PUBLIC_ACTIONS, SELF_CHECKED_ACTIONS } from "../../lib/actions/action-access";

// The repo's own guards: an action calling one of these has made its permission decision.
// requireCustomer and requireAccountUser only prove someone is signed in, so an action that relies on them is listed with why
// it can only reach the caller's own records.
const GUARDS = ["staffAction", "orderAction", "requirePermission", "requirePagePermission", "requirePermissionIn", "assertCanManageOrder", "assertCanManageDelivery"];

type Node = { type: string; start: number; end: number; directive?: string; declaration?: { type: string; id?: { name: string } | null; body?: { start: number; end: number } } | null };

function actions() {
  const files = execFileSync("git", ["ls-files"], { encoding: "utf8" }).split("\n").filter((f) => /\.tsx?$/.test(f) && !/__tests__|\.test\./.test(f));
  return files.flatMap((file) => {
    const code = readFileSync(file, "utf8");
    if (!code.includes("use server")) return [];
    const body = parseSync(file, code).program.body as unknown as Node[];
    if (body[0]?.directive !== "use server") return [];
    return body.flatMap((n) => (n.declaration?.type === "FunctionDeclaration" ? [{ key: `${file}#${n.declaration.id!.name}`, body: code.slice(n.declaration.body!.start, n.declaration.body!.end) }] : []));
  });
}

const calls = (body: string, name: string) => new RegExp(`\\b${name}\\s*(<[^>]*>)?\\(`).test(body.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ""));
const all = actions();

describe("every server action decides who may call it", () => {
  it("finds the actions", () => {
    expect(all.length).toBeGreaterThan(250);
  });

  it("calls a guard, or is listed with the check it makes or the reason it is public", () => {
    const undecided = all.filter((a) => !GUARDS.some((g) => calls(a.body, g)) && !(a.key in PUBLIC_ACTIONS) && !(a.key in SELF_CHECKED_ACTIONS)).map((a) => a.key);
    expect(undecided).toEqual([]);
  });

  it("still makes the check each self-checked action is listed with", () => {
    const broken = Object.entries(SELF_CHECKED_ACTIONS).filter(([key, { via }]) => {
      const action = all.find((a) => a.key === key);
      return !action || !calls(action.body, via);
    });
    expect(broken.map(([key]) => key)).toEqual([]);
  });

  it("keeps no entry for an action that is gone, and gives every entry a reason", () => {
    const keys = new Set(all.map((a) => a.key));
    expect([...Object.keys(PUBLIC_ACTIONS), ...Object.keys(SELF_CHECKED_ACTIONS)].filter((k) => !keys.has(k))).toEqual([]);
    for (const [key, reason] of Object.entries(PUBLIC_ACTIONS)) expect(reason.trim(), key).not.toBe("");
    for (const [key, { why }] of Object.entries(SELF_CHECKED_ACTIONS)) expect(why.trim(), key).not.toBe("");
  });
});
