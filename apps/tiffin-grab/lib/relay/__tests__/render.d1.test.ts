import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openD1 } from "@/db/d1/spike/harness";
import * as s from "@/db/d1/schema";
import { UNSUBSCRIBE_TOKEN, renderRelayEmail } from "../render.d1";

let h: Awaited<ReturnType<typeof openD1>>;

beforeAll(async () => {
  h = await openD1();
  await h.db.insert(s.organization).values({ name: "TiffinGrab", clientCode: "TG", isDefaultLocation: true, address: "100 King St W, Toronto" } as never);
});

afterAll(async () => {
  await h.close();
});

describe("render.d1", () => {
  it("renders code templates, handles disabled/missing overrides, and appends marketing unsubscribe footer from brand org", async () => {
    expect(
      await renderRelayEmail(
        h.db,
        { event: "menu_reminder", locale: "en", vars: { meals: false }, stream: "transactional" },
        { event: "menu_reminder", locale: "en", subject: "Sub", intro: null, enabled: false },
      ),
    ).toBe("disabled");

    expect(
      await renderRelayEmail(h.db, { event: "no_such_event", locale: "en", vars: {}, stream: "transactional" }, null),
    ).toBe("missing");

    const rendered = await renderRelayEmail(
      h.db,
      {
        event: "menu_reminder",
        locale: "en",
        vars: { meals: false, deadline: "Thu <b>6pm</b>", url: "https://example.com" },
        stream: "marketing",
      },
      { event: "menu_reminder", locale: "en", subject: "Custom {{deadline}}", intro: "Pick by {{deadline}}", enabled: true },
    );
    expect(typeof rendered).toBe("object");
    if (typeof rendered === "object") {
      expect(rendered.subject).toContain("Custom Thu");
      expect(rendered.html).toContain("Pick by Thu &lt;b&gt;6pm&lt;/b&gt;");
      expect(rendered.html).toContain(UNSUBSCRIBE_TOKEN);
      expect(rendered.html).toContain("100 King St W, Toronto");
    }
  });
});
