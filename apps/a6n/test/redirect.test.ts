import { env, SELF } from "cloudflare:test";
import { beforeAll, expect, test } from "vitest";
import { insertUser, signIn } from "./helpers";
import { applyMigrations } from "./migrate";

beforeAll(applyMigrations);

const get = (path: string, cookie: string) => SELF.fetch(`http://localhost${path}`, { redirect: "manual", headers: { cookie } });

async function owner(email: string): Promise<string> {
  const id = await insertUser(email, "owner");
  await env.DB.prepare("update users set password_set = 1 where id = ?").bind(id).run();
  return signIn(email);
}

test("each old organisation URL redirects to its new one with the search kept", async () => {
  const cookie = await owner("moved-owner@example.com");
  for (const [from, to] of [
    ["/settings/members", "/organization/members"],
    ["/settings/roles", "/organization/roles"],
    ["/settings/teams", "/organization/teams"],
    ["/settings/org-chart", "/organization/org-chart"],
    ["/team", "/organization/members"],
  ]) {
    const res = await get(`${from}?q=ann&role=member`, cookie);
    expect(res.status, from).toBeGreaterThanOrEqual(300);
    expect(res.status, from).toBeLessThan(400);
    const url = new URL(res.headers.get("location")!, "http://localhost");
    expect(url.pathname).toBe(to);
    expect(url.search).toBe("?q=ann&role=member");
  }
});

test("the organisation pages and the settings directory render with a6n's own copy", async () => {
  const cookie = await owner("pages-owner@example.com");
  for (const [path, title, texts] of [
    ["/organization", "Details", ["Business details", ">Save</button>", "Up to 80 characters.", "The name people see in the sidebar and in invites."]],
    ["/organization/members", "Members", ["pages-owner@example.com", "Open inquiries", "Invite Team Members"]],
    ["/organization/roles", "Roles", ["Create role", " permissions"]],
    ["/organization/teams", "Teams", ["Create team"]],
    ["/organization/org-chart", "Org chart", ["Who reports to whom"]],
    ["/settings/account", "Account", ["password"]],
    ["/settings", "Settings", ["Search settings"]],
  ] as const) {
    const res = await get(path, cookie);
    expect(res.status, path).toBe(200);
    const html = await res.text();
    for (const text of texts) expect(html, path).toContain(text);
    expect(html, path).toContain(`>${title}</h1>`);
    expect(html, path).toContain('href="/organization"');
  }
});
