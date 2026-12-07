import { createElement as h, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { InviteForm } from "../invite-dialog";

// The members page shows the inline form while the "Invite member" dialog can open over it.
test("two invite forms on one page share no id, and every label points at its own field", () => {
  const props = { done: () => {}, roles: [] };
  const html = renderToStaticMarkup(h(Fragment, null, h(InviteForm, { ...props, inline: true }), h(InviteForm, props)));
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const targets = [...html.matchAll(/<label[^>]*\sfor="([^"]+)"/g)].map((m) => m[1]);
  expect(new Set(ids).size).toBe(ids.length);
  expect(targets).toHaveLength(4);
  expect(new Set(targets).size).toBe(4);
  for (const target of targets) expect(ids).toContain(target);
});
