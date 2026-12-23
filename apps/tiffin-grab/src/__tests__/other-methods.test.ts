import { describe, expect, it } from "vitest";
import { otherMethods } from "../lib/other-methods";

const ask = (method: string) => otherMethods("POST", "GET")({ request: new Request("http://localhost/api/x", { method }) });

describe("a method an API route leaves out", () => {
  it("lists what the address takes when asked for its options", async () => {
    const res = ask("OPTIONS");
    expect([res.status, res.headers.get("allow")]).toEqual([204, "GET, HEAD, OPTIONS, POST"]);
  });

  it("is refused", async () => {
    const res = ask("PUT");
    expect([res.status, await res.text()]).toEqual([405, ""]);
  });
});
